import { motion } from 'motion/react'
import { Outlet, useParams } from 'react-router'
import { useWide } from '../lib/wide'
import { Picture } from '../ui/Picture'
import { Ledger } from './Ledger'

/** Phones show the list or one account. Laptops show both side by side. */
export function LedgerLayout() {
  const { id } = useParams()
  const wide = useWide()
  if (!wide) return id ? <Outlet /> : <Ledger />
  return (
    <div className="split">
      <section className="pane" aria-label="Customers">
        <Ledger />
      </section>
      <motion.section
        key={id ?? 'none'} className="pane" aria-label="Account"
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}
      >
        {id ? (
          <Outlet />
        ) : (
          <div className="paper pick">
            <Picture name="sharma-chai" alt="" width={702} height={1200} sizes="220px" />
            <h2>Pick a customer</h2>
            <p>Their entries and balance open here.</p>
          </div>
        )}
      </motion.section>
    </div>
  )
}
