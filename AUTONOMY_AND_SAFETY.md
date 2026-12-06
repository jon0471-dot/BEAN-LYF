# Autonomy and safety

AI output is untrusted data, never authority.

Every proposed action must use a finite typed schema and deterministic policy validation. The policy layer must default-deny shell execution, arbitrary code, arbitrary filesystem access, network access, software installation, permission changes and cross-companion private memory access. Only explicitly permitted, bounded and auditable actions may execute.

RIISHE coordinates work. GIFTZ may propose behavior or code, but its output must be validated before it can influence the application. The runtime must use a constrained action interpreter, not unrestricted evaluation or generated host scripts.

Pause, safe shutdown and user control must function independently of AI inference. Every completed or rejected action must retain an auditable result. Production policy enforcement and security review remain unfinished acceptance work.
