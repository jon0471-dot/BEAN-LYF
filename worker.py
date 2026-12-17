"""Private, newline-delimited JSON transport for one Godot parent. No network service."""
import json
from queue import Queue, Empty, Full
import sys
from threading import Event, Lock, Thread
import traceback

from bean import engines, voice
from bean.storage import Library

output_lock = Lock()


def send(event, **payload):
    with output_lock:
        print(json.dumps({"event":event, **payload},ensure_ascii=True,separators=(",",":"),allow_nan=False),flush=True)


def present(m):
    if not m:
        return None
    return {k:m[k] for k in ("name","id","folder","version","spec","description","approved","concept",
                              "checks","planner","personality","voice","references","edits")}


class Worker:
    def __init__(self, mode):
        self.mode = mode
        self.library = Library()
        self.q = Queue(maxsize=12)
        self.lock = Lock()
        self.cancel = Event()
        self.desktop = None
        self.disallowed = set()
        if mode=="agent":
            from bean.desktop import DesktopSession
            self.desktop = DesktopSession(lambda why:send("permission", apps=[], message=why),lease_seconds=8)
        self.thread = Thread(target=self.work,daemon=True)
        self.thread.start()

    def state(self):
        m = self.library.get()
        problem = ""
        if m:
            try:
                self.library.verify(m)
                self.disallowed.discard(m["id"])
            except (ValueError, OSError) as exc:
                # Keep other revisions accessible, even when an active asset was lost.
                self.disallowed.add(m["id"])
                m = None
                problem = str(exc)
        return dict(active=present(m), library=self.library.catalog(),
                    history=self.library.recent(m["owner"]) if m else [], warning=problem)

    def stop(self):
        with self.lock:
            self.cancel.set()
            self.cancel = Event()
            while True:
                try:
                    self.q.get_nowait()
                except Empty:
                    break
        if self.desktop:
            self.desktop.revoke()

    def handle(self, r):
        op = r["op"]
        if op == "ping":
            if self.desktop:
                self.desktop.heartbeat()
            return
        if op=="stop":
            self.stop()
            send("stopped")
            return
        if self.desktop and op=="allow":
            self.desktop.grant(r["apps"])
            send("permission",apps=self.desktop.allowed,message="Desktop access is on. Press Esc to stop.")
            return
        if self.desktop and op=="revoke":
            self.desktop.revoke()
            return
        if r.get("redirect") and op in ("ask","create"):
            self.stop()
        with self.lock:
            try:
                self.q.put_nowait((r,self.cancel,self.desktop.epoch if self.desktop else 0))
            except Full:
                raise ValueError("The local queue is full. Stop a job before adding more.")

    def work(self):
        while True:
            job = self.q.get()
            if job is None:
                return
            r, stop, epoch = job
            op = r["op"]
            def progress(who, message):
                engines.checkpoint(stop)
                send("progress", op=op, who=who, message=message)
            try:
                engines.checkpoint(stop)
                if self.mode=="creator" and op=="create":
                    from bean.creator import create
                    result = dict(draft=present(create(self.library,r,stop,progress)))
                elif self.mode!="agent":
                    raise ValueError("Unsupported creation operation.")
                elif op in ("approve","select","state"):
                    if op!="state":
                        self.desktop.revoke()
                        self.library.select(r["id"],approve=(op=="approve"))
                    result = self.state()
                elif op=="preview":
                    result = dict(draft=present(self.library.verify(self.library.get(r["id"]))))
                elif op=="forget" and r.get("confirm") is True:
                    m = self.library.get()
                    if not m or m["id"]!=r["id"]:
                        raise ValueError("The active lifeform changed.")
                    self.library.forget(m["owner"])
                    result = self.state()
                elif op in ("ask","conversation"):
                    from bean.agent import respond
                    if r.get("id") in self.disallowed:
                        raise ValueError("This revision failed its integrity check. Choose a working version.")
                    result = respond(self.library,self.desktop,epoch,r,stop,progress)
                elif op=="export":
                    from bean.export import export_bundle
                    progress("GIFTZ","Copying and verifying the selected files")
                    result = export_bundle(self.library,r["id"],r["destination"],project=r.get("project",""),
                                           include_references=False,stop=stop)
                elif op=="listen":
                    with engines.compute_slot(stop):
                        progress("GANZII","Listening for five seconds…")
                        result = voice.record_and_transcribe(5,language=r.get("lang","auto"),cancel=stop,
                            on_captured=lambda:progress("GANZII","Transcribing locally…"))
                    if r.get("continuous") is True:
                        from bean.dialogue import classify_transcript
                        result.update(classify_transcript(result["text"], result.get("language","auto")))
                elif op=="sample":
                    m = self.library.get(r["id"])
                    from pathlib import Path
                    import wave
                    from array import array
                    wavpath = Path(m["folder"])/"voice.wav"
                    with wave.open(str(wavpath)) as wav:
                        step = wav.getframerate()//30
                        data = array("h",wav.readframes(wav.getnframes()))
                        envelope = [min(1,max(map(abs,data[k:k+step]))/14500) for k in range(0,len(data),step)]
                    result = {"speech":{"path":str(wavpath),"envelope":envelope,"fps":30}}
                else:
                    raise ValueError("Unsupported operation.")
                if not stop.is_set():
                    send("result",op=op,**result)
            except Exception as exc:
                if not stop.is_set():
                    send("error",op=op,message=str(exc)[:900] or type(exc).__name__)
                    traceback.print_exc(file=sys.stderr)


def main(mode):
    if mode not in ("creator","agent"):
        raise SystemExit("Use worker.py creator or worker.py agent")
    w = Worker(mode)
    send("ready",mode=mode,engines=engines.available(),voice=voice.capabilities())
    try:
        for raw in sys.stdin.buffer:
            try:
                if len(raw)>150000:
                    raise ValueError("The request is too long.")
                data = json.loads(raw)
                if data["op"]=="quit":
                    break
                w.handle(data)
            except Exception as exc:
                send("error",op="request",message=str(exc)[:350])
    finally:
        w.stop()
        # Give the worker a chance to terminate inference and remove temporary
        # render files when the parent closes or the private pipe disconnects.
        w.q.put_nowait(None)
        w.thread.join(timeout=6)


if __name__=="__main__":
    main(sys.argv[1])
