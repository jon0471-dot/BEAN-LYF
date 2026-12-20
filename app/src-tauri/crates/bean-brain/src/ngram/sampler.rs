//! Reproduce Python Random(integer_seed).randrange(total) to replay a
//! recorded generation. This sampler is only for empirical token selection.
const N: usize = 624;
pub(super) struct Sampler {
    mt: [u32; N],
    index: usize,
}

impl Sampler {
    pub(super) fn new(seed: u64) -> Self {
        let words = [seed as u32, (seed >> 32) as u32];
        let key = &words[..if words[1] == 0 { 1 } else { 2 }];
        let mut mt = [0; N];
        mt[0] = 19650218u32;
        for i in 1..N {
            let prev = mt[i - 1];
            mt[i] = (prev ^ (prev >> 30))
                .wrapping_mul(1812433253)
                .wrapping_add(i as u32);
        }
        let mut i = 1;
        // The random module seeds MT19937 from little-endian 32-bit words.
        for k in 0..N {
            let j = k % key.len();
            let prev = mt[i - 1];
            mt[i] = (mt[i] ^ (prev ^ (prev >> 30)).wrapping_mul(1664525))
                .wrapping_add(key[j])
                .wrapping_add(j as u32);
            i += 1;
            if i == N {
                mt[0] = mt[N - 1];
                i = 1;
            }
        }
        for _ in 1..N {
            let prev = mt[i - 1];
            mt[i] = (mt[i] ^ (prev ^ (prev >> 30)).wrapping_mul(1566083941)).wrapping_sub(i as u32);
            i += 1;
            if i == N {
                mt[0] = mt[N - 1];
                i = 1;
            }
        }
        mt[0] = 0x80000000;
        Self { mt, index: N }
    }
    fn next(&mut self) -> u32 {
        if self.index == N {
            for i in 0..N {
                let word = (self.mt[i] & 0x80000000) | (self.mt[(i + 1) % N] & 0x7fffffff);
                self.mt[i] = self.mt[(i + 397) % N]
                    ^ (word >> 1)
                    ^ if word & 1 == 0 { 0 } else { 0x9908b0df };
            }
            self.index = 0;
        }
        let mut y = self.mt[self.index];
        self.index += 1;
        y ^= y >> 11;
        y ^= (y << 7) & 0x9d2c5680;
        y ^= (y << 15) & 0xefc60000;
        y ^ (y >> 18)
    }
    pub(super) fn below(&mut self, total: u32) -> u32 {
        debug_assert!(total > 0);
        loop {
            let sample = self.next() >> total.leading_zeros();
            if sample < total {
                return sample;
            }
        }
    }
}
