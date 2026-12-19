/** Every animation in the product uses these. */
export const ease = [0.22, 1, 0.36, 1] as const
export const spring = { type: 'spring', stiffness: 400, damping: 32 } as const
/** Larger things that travel further: the orb, sheets. */
export const glide = { type: 'spring', stiffness: 260, damping: 28 } as const
/** How long the login picture takes to move into the shop. */
export const LEAVE_MS = 450
export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
