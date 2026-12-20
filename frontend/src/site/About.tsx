import { motion } from 'motion/react'
import { Link } from 'react-router'
import { Picture } from '../ui/Picture'
import { Snow } from '../ui/Snow'
import { Rise } from './Rise'

/** Everyone in the shop, left to right. The shopkeeper stands in front. */
const FAMILY = [
  { name: 'pinky', w: 819 },
  { name: 'ramesh', w: 806 },
  { name: 'sharma-speaking', w: 872 },
  { name: 'meena', w: 792 },
  { name: 'dadaji', w: 854 },
]

const PROBLEM = [
  {
    art: 'ramesh', w: 806, tint: 'pink', title: 'It is not written down',
    text: 'A regular takes milk and says “likh lena”. Three people are waiting. By closing time the amount is forgotten.',
    alt: 'A customer handing over some money, with a milk can beside him',
  },
  {
    art: 'dadaji', w: 854, tint: 'teal', title: 'It is hard to find',
    text: 'Two customers are called Suresh. A page tears. Adding up one account means turning many pages.',
    alt: 'An old shopkeeper holding a stuffed red ledger as pages fall out',
  },
  {
    art: 'sharma-speaking', w: 872, tint: 'amber', title: 'It is awkward to ask',
    text: 'The customer is also a neighbour. Without a clear account, the shopkeeper stays quiet, and the money stays out.',
    alt: 'Sharma ji speaking to his phone',
  },
]

const WINTER = [
  ['Cold, full hands', 'You are weighing gajar and gur. Nobody wants to put it all down to hold a pen.'],
  ['A crowded counter', 'Weddings, Christmas, New Year, Lohri and Sankranti fall between November and January.'],
  ['More udhaar', 'Bigger orders, more of them on credit, and more entries missed.'],
] as const

/** People waiting at the counter. */
const CROWD = FAMILY.filter((f) => ['pinky', 'ramesh', 'dadaji'].includes(f.name))

const BUILT = [
  ['You speak', 'In Hindi, English or both, even two customers in one sentence. It asks when something is missing.'],
  ['It keeps the khata', 'It reads each entry back, saves it after your haan, and answers “who owes me the most?”'],
  ['It helps you collect', 'It shows who is late, and writes a polite WhatsApp message for you to send.'],
] as const

const SAFE = [
  ['The AI only proposes', 'It listens and suggests an entry. It has no way to write in the khata.'],
  ['Code checks it', 'The customer must be in your shop, and the amount must be one you said. If not, the app asks you.'],
  ['Balances come from the database', 'They are added up from your entries. The AI never works out or guesses a balance.'],
  ['You say haan', 'Say it, or tap Confirm. Nothing is saved without it, and a cancelled entry stays where you can see it.'],
] as const

const AWS = [
  ['The app', 'Amplify', 'Builds it and puts it online.'],
  ['Login', 'Cognito', 'Accounts and passwords. Each shop sees only its own khata.'],
  ['Requests', 'API Gateway, 2 Lambdas', 'One Lambda understands speech, the other keeps the khata.'],
  ['Khata', 'DynamoDB', 'Saves the entry and the new balance together.'],
  ['Voice', 'Transcribe, S3, Polly', 'Hears you, deletes the clips after one day, and reads entries aloud.'],
  ['Every day', 'EventBridge, CloudWatch, SNS', 'Reminders at 9 am, the day’s total at 9 pm, and an email to us if something fails.'],
] as const

const CREDITS = [
  ['Characters and shop pictures', 'Made by us with Google Gemini.'],
  ['Fonts', 'Plus Jakarta Sans, Instrument Serif and Yatra One, under the SIL Open Font License.'],
  ['Icons', 'Phosphor Icons, under the MIT licence. The AWS icons in the diagram belong to Amazon Web Services.'],
  ['Our code', 'Open source, under the MIT licence.'],
] as const

export function About() {
  return (
    <>
      <section className="family on-red lines">
        <Snow />
        <div className="family-text">
          <h1>Meet your AI munshi</h1>
          <p>Khata Munshi is for every day in a kirana shop, and it helps most in winter and the festive season.</p>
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

      <section id="problem" className="tale slide">
        <Rise>
          <h2>The problem</h2>
          <p className="lead">Small shops sell on trust. The udhaar is kept in a paper book, and paper is slow.</p>
        </Rise>
        <ol>
          {PROBLEM.map((s, i) => (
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

      <section id="winter" className="cold on-red lines">
        <Snow />
        <div className="cold-in">
          <div>
            <Rise>
              <h2>Why winter makes it worse</h2>
            </Rise>
            <ul>
              {WINTER.map(([title, text], i) => (
                <li key={title}>
                  <Rise i={i + 1}>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </Rise>
                </li>
              ))}
            </ul>
          </div>
          <Rise className="cold-art" i={1}>
            {CROWD.map((c) => (
              <Picture key={c.name} name={c.name} alt="" width={c.w} height={1200} sizes="(min-width: 800px) 26vw, 45vw" />
            ))}
          </Rise>
        </div>
      </section>

      <section id="built" className="beliefs slide">
        <Rise className="beliefs-art">
          <Picture name="sharma-chai" alt="Sharma ji on a stool, drinking chai and looking at his phone" width={702} height={1200} sizes="(min-width: 800px) 28vw, 50vw" />
        </Rise>
        <div>
          <h2>What we built</h2>
          <ul>
            {BUILT.map(([title, text], i) => (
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

      <section id="safe" className="safe on-red lines">
        <div className="safe-in">
          <Rise>
            <h2>Safe by design</h2>
            <p className="lead">A khata is about money and trust, so the AI is never left alone with it.</p>
          </Rise>
          <dl>
            {SAFE.map(([title, text], i) => (
              <Rise key={title} i={i}>
                <dt>{title}</dt>
                <dd>{text}</dd>
              </Rise>
            ))}
          </dl>
        </div>
      </section>

      <section id="aws" className="aws slide">
        <Rise>
          <h2>Built on AWS</h2>
          <p className="lead">There are no servers to look after. Almost all of it runs in the Mumbai region.</p>
        </Rise>
        <Rise className="aws-map">
          {/* On a phone the diagram keeps a readable size and moves sideways. */}
          <div tabIndex={0} role="group" aria-label="Architecture diagram">
            <Picture
              name="architecture" width={1800} height={990} sizes="(min-width: 800px) 1200px, 860px"
              alt="The browser app uses Amplify, Cognito and API Gateway. Two Lambdas use Transcribe, S3, DynamoDB and Polly. EventBridge starts the daily jobs, and CloudWatch and SNS report errors. Groq and Gemini are outside AWS."
            />
          </div>
        </Rise>
        <dl>
          {AWS.map(([job, service, text], i) => (
            <Rise key={job} i={i % 3}>
              <dt>
                {job}: <b>{service}</b>
              </dt>
              <dd>{text}</dd>
            </Rise>
          ))}
        </dl>
      </section>

      <section id="team" className="makers on-red lines">
        <Snow />
        <Rise className="makers-text">
          <h2>Team Winter Stack</h2>
          <p>Khata Munshi is designed and built by Vinayak, Tejukumar and Tejaswi.</p>
          <Link to="/contact" className="btn btn-white">
            Contact us
          </Link>
        </Rise>
        <div className="makers-scene" aria-hidden="true">
          <Picture className="makers-street" name="street" alt="" width={1600} height={548} sizes="(min-width: 800px) 90vw, 180vw" />
          <div className="shopfront">
            <Picture name="store-front" alt="" width={1526} height={1200} sizes="(min-width: 800px) 46vw, 108vw" />
            <p className="sign">Vinayak, Tejukumar & Tejaswi</p>
          </div>
          <Picture className="makers-sacks" name="sacks" alt="" width={1600} height={590} sizes="(min-width: 800px) 24vw, 50vw" />
        </div>
      </section>

      <section id="credits" className="quick">
        <Rise>
          <h2>Credits</h2>
        </Rise>
        <dl>
          {CREDITS.map(([title, text], i) => (
            <Rise key={title} i={i % 2}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </Rise>
          ))}
        </dl>
      </section>
    </>
  )
}
