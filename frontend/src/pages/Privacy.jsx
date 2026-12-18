import { Link } from 'react-router-dom';
import { useSite } from '../hooks';

export default function Privacy() {
  const site = useSite();
  const c = site?.content || {};
  return (
    <section className="section">
      <div className="container legal">
        <div className="section-header"><h1 className="section-title">Privacy Policy</h1></div>
        <div className="white-panel">
          <p className="legal-date">Last updated 17 December 2026</p>
          <p>
            This page explains what the KEB Accounts Officers Association (&quot;the Association&quot;) collects when you use this website,
            why it is collected, who can see it, and how you can ask for it to be corrected or removed.
          </p>

          <h2>What we collect</h2>
          <ul>
            <li><strong>If you create an account:</strong> your name, e-mail address, mobile number and a password. The password is stored only in scrambled (hashed) form; nobody at the Association can read it.</li>
            <li><strong>If you apply for membership:</strong> the particulars on the Association&apos;s application form: designation, workplace, qualification, date of birth, service dates, office and home addresses and phone numbers, a passport-size photograph, your declaration, and your Aadhaar and PAN numbers.</li>
            <li><strong>If you book a room or hall:</strong> the name and contact details you give, the dates, the rooms or halls requested, and the payments recorded against the booking.</li>
            <li><strong>If you write to the office:</strong> the name, contact details and message you send through the contact form.</li>
            <li><strong>Staff actions:</strong> the site keeps a log of what office staff do (for example approving an application), with the date and the staff member&apos;s name.</li>
          </ul>

          <h2>Aadhaar and PAN</h2>
          <p>
            These numbers are asked for only on the membership application, to prevent one person being registered twice.
            They are stored encrypted. Office staff normally see only the last four digits.
          </p>

          <h2>Why we collect it</h2>
          <ul>
            <li>To decide membership applications, keep the member register and record fees.</li>
            <li>To handle room and hall bookings and their payments.</li>
            <li>To answer your messages.</li>
            <li>To keep the website secure and to be able to show who changed what.</li>
          </ul>

          <h2>Who can see it</h2>
          <p>
            Only the Association&apos;s authorised officials (administrators and the master administrator) can see applications, member details and bookings.
            Other members and visitors cannot. We do not sell your details and we do not share them with advertisers or other organisations.
            Photographs of office bearers and the gallery are public because they are published on purpose.
          </p>

          <h2>Cookies and tracking</h2>
          <p>
            When you log in, the site keeps you signed in with one secure cookie that is used only for that purpose and is removed when you log out.
            The site has no advertising, no analytics and no third-party trackers, and it loads no fonts or scripts from other companies.
          </p>

          <h2>Payments</h2>
          <p>
            The site does not store card numbers, UPI IDs or bank account details. It records only the receipt, the amount, the date and the method chosen.
          </p>

          <h2>E-mail and SMS</h2>
          <p>The site does not send e-mail or SMS. Notices to you, such as a decision on your application, appear on your dashboard after you log in.</p>

          <h2>How long we keep it</h2>
          <p>
            Member and booking records are kept for as long as the Association needs them for its register, its accounts and its legal obligations.
            Details of a person who applies and is not accepted are kept so that the office can answer questions about the application.
          </p>

          <h2>Your choices</h2>
          <p>
            You can ask the office to show you the details it holds about you, to correct them, or to remove them where the Association is not required to keep them.
            Write to the office using the <Link to="/contact" className="link-magenta">contact page</Link>
            {c.office_address ? ` or visit: ${c.office_address}` : ''}.
          </p>

          <h2>Changes to this page</h2>
          <p>If this policy changes, the new version will be published here with a new date.</p>
        </div>
      </div>
    </section>
  );
}
