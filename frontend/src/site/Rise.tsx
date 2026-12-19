import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { ease } from '../lib/motion'

/** Rises 24px and fades in, once, when a fifth of it is on screen. `i` sets its place in the stagger. */
export function Rise({ children, i = 0, className }: { children: ReactNode; i?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.6, delay: i * 0.06, ease }}
    >
      {children}
    </motion.div>
  )
}
