import { GithubLogoIcon } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { Picture } from '../ui/Picture'
import { Rise } from './Rise'

const STALLS = [
  { name: 'Vinayak', tint: 'amber', art: 'crates', w: 550, h: 389 },
  { name: 'Tejukumar', tint: 'green', art: 'sacks', w: 1600, h: 590 },
  { name: 'Tejaswi', tint: 'teal', art: 'milk-can', w: 238, h: 381 },
]

export function Contact() {
  return (
    <>
      <section className="prose-top on-red lines">
        <div>
          <div>
            <h1>Come and talk to us</h1>
            <p>Khata Munshi is an AI assistant for kirana shops, made by three of us. Tell us what worked in your shop, and what did not.</p>
          </div>
          <div className="about-art">
            <Picture name="pinky" alt="A young woman sending messages from her phone" width={819} height={1200} sizes="(min-width: 800px) 30vw, 70vw" eager />
          </div>
        </div>
      </section>
      <section className="stalls">
        <h2>The three of us</h2>
        <ul>
          {STALLS.map((s, i) => (
            <li key={s.name}>
              <Rise i={i} className={`stall ${s.tint}`}>
                <div className="awning" />
                <h3>{s.name}</h3>
                <div className="stall-goods">
                  <Picture name={s.art} alt="" width={s.w} height={s.h} sizes="280px" />
                </div>
              </Rise>
            </li>
          ))}
        </ul>
        <Rise className="stalls-more">
          <p>The whole project is on GitHub. You can read the code there, ask a question or report a problem.</p>
          <div>
            <a className="btn btn-main" href="https://github.com/TejuKumarPS/khata-munshi" target="_blank" rel="noreferrer">
              <GithubLogoIcon size={20} weight="fill" /> Open GitHub
            </a>
            <Link className="btn btn-soft" to="/?s=faq">
              Read the FAQ
            </Link>
          </div>
        </Rise>
      </section>
    </>
  )
}
