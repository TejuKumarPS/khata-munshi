import { UserIcon } from '@phosphor-icons/react'
import { Picture } from '../ui/Picture'
import { Rise } from './Rise'

const BELIEFS = [
  ['Ask before writing', 'A wrong entry costs a friendship. So the app reads every entry back, and waits for your yes.'],
  ['The shop comes first', 'It has to work with a customer waiting, a fan running and flour on your hands.'],
  ['Your khata is yours', 'We do not ask for your customers’ phone numbers, and recordings are deleted after one day.'],
] as const

// Placeholders until the team sends names and roles.
const TEAM = ['Product and voice', 'Ledger and data', 'Design and app']

export function About() {
  return (
    <>
      <section className="prose-top on-red lines">
        <div>
          <div>
            <h1>Every kirana shop deserves a munshi</h1>
            <p>A munshi kept the accounts so the owner could run the shop. We are building one that listens.</p>
          </div>
          <div className="about-art">
            <Picture name="dadaji" alt="An old shopkeeper holding a stuffed red ledger as pages fall out" width={854} height={1200} sizes="(min-width: 800px) 30vw, 70vw" eager />
          </div>
        </div>
      </section>
      <section className="about-story">
        <Rise>
          <h2>Sharma ji’s notebook</h2>
          <p>
            Sharma ji sells atta, oil and biscuits to the same two hundred families he has always sold to. Half of them
            pay at the end of the month. He writes what they owe in a red notebook beside the scale.
          </p>
          <p>
            On a busy evening he does not write. He tells himself he will remember: Ramesh, two hundred, the one from
            B-block. By closing time there were eleven of those, and he remembers nine.
          </p>
          <p>
            He never asks about the other two. He would rather lose the money than be wrong in front of a neighbour.
            Khata Munshi is for that evening. He says it out loud as it happens, and it is written down.
          </p>
        </Rise>
      </section>
      <section className="beliefs">
        <h2>What we believe</h2>
        <ol>
          {BELIEFS.map(([title, text], i) => (
            <li key={title}>
              <Rise i={i}>
                <h3>{title}</h3>
                <p>{text}</p>
              </Rise>
            </li>
          ))}
        </ol>
      </section>
      <section className="team">
        <h2>The team</h2>
        <ul>
          {TEAM.map((role) => (
            <li key={role}>
              <span aria-hidden="true">
                <UserIcon size={26} />
              </span>
              <strong>Name to come</strong>
              {role}
            </li>
          ))}
        </ul>
      </section>
      <section id="contact" className="contact">
        <h2>Contact</h2>
        <p>Questions, ideas, or a shop we should visit? Write to us.</p>
        <a href="mailto:hello@khatamunshi.example">hello@khatamunshi.example</a>
      </section>
    </>
  )
}
