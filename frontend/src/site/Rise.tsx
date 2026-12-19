import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { ease } from '../lib/motion'

/** Rises and fades in each time a fifth of it comes on screen, scrolling down or up. `i` sets its place in the stagger. */
export function Rise({ children, i = 0, className }: { children: ReactNode; i?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 32 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ amount: 0.2 }}
      transition={{ duration: 0.6, delay: i * 0.06, ease }}
    >
      {children}
    </motion.div>
  )
}
