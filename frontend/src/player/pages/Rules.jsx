import { Link } from 'react-router-dom';
import Icon from '../../components/icons';
import { usePlayer } from '../PlayerContext';
import { fmt } from '../../format';
import { PlayerPageHeader, VirtualNotice } from '../shared';

const SECTIONS = [
  { id: 'basics', label: 'The basics' },
  { id: 'bets', label: 'Bet types & payouts' },
  { id: 'timing', label: 'Game timing' },
  { id: 'points', label: 'Virtual points' },
  { id: 'faq', label: 'FAQ' },
];

export default function Rules() {
  const { wallet } = usePlayer();
  const daily = wallet?.dailyBonus?.amount;
  return (
    <div className="stack">
      <PlayerPageHeader icon="book" title="Game Rules" subtitle="Everything you need to know to play." />
      <div className="rules-grid">
        <div className="stack">
          <section className="card" id="basics">
            <div className="card-header"><h2><Icon name="dice" size={22} />The basics</h2></div>
            <div className="prose">
              <p>Each game draws two single digits: an <strong>Open</strong> number and a <strong>Close</strong> number. Together they make the <strong>Jodi</strong> (open digit followed by close digit). For example, open 4 and close 8 gives jodi 48.</p>
              <p>Before betting closes, you predict one or more of these numbers and stake virtual points. When the result is declared, winning bets are paid automatically.</p>
            </div>
          </section>

          <section className="card flush" id="bets">
            <div className="card-header"><h2><Icon name="list" size={22} />Bet types &amp; payouts</h2></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Type</th><th>You pick</th><th>Wins when</th><th className="num">Default payout</th></tr></thead>
                <tbody>
                  <tr><td><strong>Open</strong></td><td>One digit, 0–9</td><td>It matches the open number</td><td className="num gold strong">9×</td></tr>
                  <tr><td><strong>Close</strong></td><td>One digit, 0–9</td><td>It matches the close number</td><td className="num gold strong">9×</td></tr>
                  <tr><td><strong>Jodi</strong></td><td>Two digits, 00–99</td><td>It matches open + close in order</td><td className="num gold strong">90×</td></tr>
                </tbody>
              </table>
            </div>
            <div className="prose" style={{ padding: '14px 20px 20px', fontSize: 14 }}>
              <p>Payouts include your stake: a 100-point open bet at 9× returns 900 points if it wins. Winnings are rounded down to whole points. Each game shows its own payouts and minimum/maximum bet on its page; those are fixed once the game opens.</p>
            </div>
          </section>

          <section className="card" id="timing">
            <div className="card-header"><h2><Icon name="clock" size={22} />Game timing</h2></div>
            <ol className="prose">
              <li><strong>Upcoming</strong>: scheduled, betting not open yet.</li>
              <li><strong>Active</strong>: betting is open between the start and closing time.</li>
              <li><strong>Awaiting result</strong>: betting has closed; the result is declared next.</li>
              <li><strong>Result out</strong>: winning bets are credited straight to your wallet.</li>
              <li><strong>Cancelled</strong>: every pending bet is refunded in full.</li>
            </ol>
          </section>

          <section className="card" id="points">
            <div className="card-header"><h2><Icon name="coins" size={22} />Virtual points</h2></div>
            <ul className="prose">
              <li>Free points come only from the daily bonus, promotions run by the team, or a welcome bonus when one is offered. Signing in never adds points.</li>
              <li>Claim a free daily bonus{daily ? ` of ${fmt(daily)} points` : ''} once every 24 hours on the <Link to="/play/bonus">Daily Bonus</Link> page.</li>
              <li>Points <strong>cannot be bought, paid out, redeemed, transferred or exchanged</strong> for cash, prizes or anything of value. A withdrawal request only asks the admin to remove virtual points from your balance.</li>
              <li>Wallet withdrawal requests are reviewed by an admin. Approved requests remove virtual points from your balance; nothing is paid out.</li>
            </ul>
          </section>

          <section className="card" id="faq">
            <div className="card-header"><h2><Icon name="info" size={22} />FAQ</h2></div>
            <details className="faq"><summary>Can I bet on more than one number?</summary><p>Yes. Place as many bets as you like while the game is open, as long as you have enough points.</p></details>
            <details className="faq"><summary>Can I cancel a bet?</summary><p>No. Bets are final once placed. If the game itself is cancelled, your stake is refunded automatically.</p></details>
            <details className="faq"><summary>When are winnings paid?</summary><p>Immediately when the result is declared. You'll see a notification and a "Bet won" entry in your transaction history.</p></details>
            <details className="faq"><summary>I ran out of points. What now?</summary><p>Claim your daily bonus. Points can't be purchased.</p></details>
            <details className="faq"><summary>Is this real-money gambling?</summary><p>No. This is a play-money game for entertainment. Points have no monetary value and there are no prizes.</p></details>
          </section>
          <VirtualNotice />
        </div>

        <aside className="hide-sm">
          <nav className="card toc" aria-label="On this page">
            <span className="small faint strong" style={{ padding: '0 10px 4px' }}>ON THIS PAGE</span>
            {SECTIONS.map((s) => <a key={s.id} href={`#${s.id}`}>{s.label}</a>)}
            <Link to="/play/games" className="btn primary" style={{ marginTop: 10 }}>Play a game</Link>
          </nav>
        </aside>
      </div>
    </div>
  );
}
