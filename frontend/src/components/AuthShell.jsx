import Icon, { Crown } from './icons';
import AppDownload from './AppDownload';

// Shared frame for the sign-in and sign-up screens.
export default function AuthShell({ children }) {
  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <div className="brand">
          <span className="brand-mark"><Crown size={46} /></span>
          <span>
            <div className="brand-name">Matka<span>Points</span></div>
            <div className="brand-tag">Number Prediction Game</div>
          </span>
        </div>
        <div>
          <h1>Play, Predict &amp; <span>Win</span></h1>
          <p className="lead">Pick your numbers, follow live results and climb the leaderboard, all with free virtual points.</p>
        </div>
        <div className="auth-features">
          <div><span className="disc gold"><Icon name="gift" /></span>Daily bonus and promotions</div>
          <div><span className="disc gold"><Icon name="bolt" /></span>Instant results and automatic payouts</div>
          <div><span className="disc gold"><Icon name="trophy" /></span>Weekly and all-time leaderboards</div>
        </div>
        <div className="vp-strip" role="note">
          <Icon name="info" size={18} />
          Play-money only. Points have no cash value and can't be bought, paid out or redeemed.
        </div>
      </aside>
      <div className="auth-panel">
        <div style={{ width: '100%', display: 'grid', justifyItems: 'center' }}>
          <div className="auth-mobile-brand brand">
            <span className="brand-mark"><Crown size={40} /></span>
            <span className="brand-name">Matka<span>Points</span></span>
          </div>
          <AppDownload compact />
          {children}
        </div>
      </div>
    </div>
  );
}
