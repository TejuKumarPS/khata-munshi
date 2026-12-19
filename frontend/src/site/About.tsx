import { motion } from 'motion/react'
import { Link } from 'react-router'
import { Picture } from '../ui/Picture'
import { Rise } from './Rise'

/** Everyone in the shop, left to right. The shopkeeper stands in front. */
const FAMILY = [
  { name: 'pinky', w: 819 },
  { name: 'ramesh', w: 806 },
  { name: 'sharma-speaking', w: 872 },
  { name: 'meena', w: 792 },
  { name: 'dadaji', w: 854 },
]

const STORY = [
  {
    art: 'dadaji', w: 854, tint: 'teal', title: 'The red notebook',
    text: 'Sharma ji’s father kept the khata by hand, in a notebook beside the scale. Pages tore. Some fell out.',
    alt: 'An old shopkeeper holding a stuffed red ledger as pages fall out',
  },
  {
    art: 'ramesh', w: 806, tint: 'pink', title: 'The busy evening',
    text: 'Ramesh takes milk and pays only a part of it. Three people are waiting, so it is not written down. By closing time, the amount is forgotten.',
    alt: 'A customer handing over some money, with a milk can beside him',
  },
  {
    art: 'sharma-speaking', w: 872, tint: 'amber', title: 'Now he just says it',
    text: '“Ramesh, 200 rupees, udhaar.” The assistant finds the right Ramesh, adds it up and reads it back. Sharma ji says yes, and turns to the next customer.',
    alt: 'Sharma ji speaking to his phone',
  },
]

const BELIEFS = [
  ['Ask before writing', 'A wrong entry can cost a friendship. The assistant reads every entry back, and waits for your yes.'],
  ['The shop comes first', 'It has to work with a customer waiting, a fan running and flour on your hands.'],
  ['Your khata is yours', 'A customer’s number is saved only if you add it, and recordings are deleted after one day.'],
] as const

export function About() {
  return (
    <>
      <section className="family on-red lines">
        <div className="family-text">
          <h1>Meet your AI munshi</h1>
          <p>A munshi kept the accounts, so the owner could run the shop. Ours is an AI assistant, and it listens.</p>
        </div>
        <div className="family-scene" aria-hidden="true">
          <Picture className="family-town" name="skyline" alt="" width={1600} height={429} sizes="100vw" eager />
          <ul>
            {FAMILY.map((f, i) => (
              <motion.li
                key={f.name} initial={{ y: '100%' }} animate={{ y: 0 }}
                transition={{ type: 'spring', stiffness: 110, damping: 16, delay: 0.15 + Math.abs(i - 2) * 0.12 }}
              >
                <Picture name={f.name} alt="" width={f.w} height={1200} sizes="(min-width: 800px) 28vw, 50vw" eager />
              </motion.li>
            ))}
          </ul>
        </div>
      </section>

      <section className="tale">
        <Rise>
          <h2>Why we made it</h2>
        </Rise>
        <ol>
          {STORY.map((s, i) => (
            <li key={s.art}>
              <Rise i={i} className={`tale-card ${s.tint}`}>
                <div className="tale-text">
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </div>
                <div className="tale-art">
                  <Picture name={s.art} alt={s.alt} width={s.w} height={1200} sizes="(min-width: 800px) 30vw, 70vw" />
                </div>
              </Rise>
            </li>
          ))}
        </ol>
      </section>

      <section className="beliefs">
        <Rise className="beliefs-art">
          <Picture name="sharma-chai" alt="Sharma ji on a stool, drinking chai and looking at his phone" width={702} height={1200} sizes="(min-width: 800px) 28vw, 50vw" />
        </Rise>
        <div>
          <h2>What we believe</h2>
          <ul>
            {BELIEFS.map(([title, text], i) => (
              <li key={title}>
                <Rise i={i}>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </Rise>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="team" className="makers on-red lines">
        <Rise className="makers-text">
          <h2>The people behind the counter</h2>
          <p>Khata Munshi is designed and built by Vinayak, Tejukumar and Tejaswi.</p>
          <Link to="/contact" className="btn btn-white">
            Contact us
          </Link>
        </Rise>
        <div className="makers-scene" aria-hidden="true">
          <Picture className="makers-street" name="street" alt="" width={1600} height={548} sizes="(min-width: 800px) 90vw, 180vw" />
          <div className="shopfront">
            <Picture name="store-front" alt="" width={1526} height={1200} sizes="(min-width: 800px) 46vw, 108vw" />
            <p>
              Vinayak, Tejukumar
              <br />& Tejaswi
            </p>
          </div>
          <Picture className="makers-sacks" name="sacks" alt="" width={1600} height={590} sizes="(min-width: 800px) 24vw, 50vw" />
        </div>
      </section>
    </>
  )
}
