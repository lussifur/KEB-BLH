import { Link } from 'react-router-dom';
import ByeLawsLink from '../components/ByeLawsLink';

export default function HowToJoin() {
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 820 }}>
        <div className="section-header"><h1 className="section-title">How to Become a Member</h1></div>
        <div className="white-panel">
          <ol className="prose" style={{ paddingLeft: 22, whiteSpace: 'normal' }}>
            <li>Read the <ByeLawsLink /> to understand membership and the fees.</li>
            <li>Fill in the online membership application (it follows the association&apos;s paper form) and attach a passport-size photo.</li>
            <li>Your application is created together with your login (as a normal user). The office accepts or rejects it. If it is rejected you stay a normal user and may apply again.</li>
            <li>If it is accepted, you get your Life Membership ID and pay the membership fee (about ₹6,650; the exact amount is shown to you) from your dashboard, online or at the office.</li>
            <li>The office verifies your payment and you become a member, able to book rooms and halls.</li>
          </ol>
          <div className="btn-row" style={{ marginTop: 18 }}>
            <Link className="btn-primary-solid" to="/apply-membership" style={{ width: 'auto' }}>Apply for Membership</Link>
            <a className="btn-outline" href="/branding/membership-application-form.jpeg" target="_blank" rel="noopener noreferrer">View the paper form</a>
            <Link className="btn-outline" to="/register">Already a life member? Register</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
