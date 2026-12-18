import { Link } from 'react-router-dom';

export default function Terms() {
  return (
    <section className="section">
      <div className="container legal">
        <div className="section-header"><h1 className="section-title">Terms of Use</h1></div>
        <div className="white-panel">
          <p className="legal-date">Last updated 17 December 2026</p>
          <p>
            By using this website you agree to these terms. The website belongs to the KEB Accounts Officers Association (&quot;the Association&quot;).
            If you do not agree, please do not use the account, application and booking features.
          </p>

          <h2>Your account</h2>
          <ul>
            <li>Give true and complete information. The office may reject an application or cancel a booking that is found to be false.</li>
            <li>Keep your password to yourself. You are responsible for what is done with your account.</li>
            <li>Tell the office if you think someone else has used your account.</li>
          </ul>

          <h2>Membership</h2>
          <ul>
            <li>Membership is decided by the office under the Association&apos;s <Link to="/about#bye-laws" className="link-magenta">Bye-Laws</Link>. Submitting an application does not make you a member.</li>
            <li>If the application is accepted, you are asked to pay the membership fee. You become a member only after the office has verified that payment.</li>
            <li>A person whose application is not accepted remains an ordinary user of this website and may apply again.</li>
          </ul>

          <h2>Rooms and halls</h2>
          <ul>
            <li>A booking form is a request. A booking is confirmed only when the office confirms it.</li>
            <li>Rates are those shown on the Rooms &amp; Halls page when the request is made. Members receive the member discount shown there.</li>
            <li>The office may refuse or cancel a booking, for example when a room is not available. Payments are then dealt with by the office.</li>
            <li>Guests must follow the rules of the premises while they stay.</li>
          </ul>

          <h2>Payments</h2>
          <p>
            Amounts are shown in rupees. A receipt is issued for every payment that is recorded.
            Online payment may be switched off at times, in which case payment is recorded at the office.
          </p>

          <h2>Using the website</h2>
          <ul>
            <li>Do not try to reach pages or data you are not allowed to see, and do not interfere with the working of the site.</li>
            <li>Do not upload anything unlawful, or photographs of other people without their consent.</li>
          </ul>

          <h2>Content</h2>
          <p>
            The text, photographs and emblem on this website belong to the Association or are used with permission.
            You may read and print them for your own use as a member or guest. You may not copy them for another purpose without the Association&apos;s consent.
          </p>

          <h2>Our responsibility</h2>
          <p>
            The Association takes care to keep the website correct and available, but it cannot promise that it will always be free of errors or interruptions.
            Where this page and the Bye-Laws differ on a matter of membership, the Bye-Laws apply.
          </p>

          <h2>Your details</h2>
          <p>How the Association handles your details is explained in the <Link to="/privacy" className="link-magenta">Privacy Policy</Link>.</p>

          <h2>Changes</h2>
          <p>These terms may be changed. The new version will be published here with a new date, and using the website after that means you accept it.</p>
        </div>
      </div>
    </section>
  );
}
