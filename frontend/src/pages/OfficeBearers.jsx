import { useApi } from '../hooks';
import { assetUrl } from '../services/api';
import { Empty, Loading, Notice } from '../components/ui';

export const GROUPS = [
  ['office_bearer', 'Office Bearers'],
  ['vice_president', 'Vice Presidents'],
  ['organizing_secretary', 'Organizing Secretaries'],
  ['leadership', 'Chairpersons, Managing Directors and Wholetime Directors'],
  ['general_manager', 'General Managers (A & HR)'],
  ['company_secretary', 'Company Secretaries'],
  ['cec_member', 'CEC Members'],
  ['circle_member', 'Circle Executive Committee Members'],
  ['special_invitee', 'Special Invitees'],
];

export function PersonCard({ p }) {
  return (
    <div className="person-card">
      {p.photoUrl ? <img className="person-photo" src={assetUrl(p.photoUrl)} alt={p.fullName} /> : <div className="person-photo">{p.fullName.charAt(0)}</div>}
      <div className="person-body">
        <strong>{p.fullName}</strong>
        <small>{p.designation}</small>
        {p.organization && <small>{p.organization}</small>}
        {p.phone && <small>{p.phone}</small>}
        {p.officePhone && <small>Office: {p.officePhone}</small>}
        {p.email && <small><a href={`mailto:${p.email}`}>{p.email}</a></small>}
      </div>
    </div>
  );
}

export default function OfficeBearers() {
  const { data, loading, error } = useApi('/office-bearers');
  return (
    <section className="section">
      <div className="container">
        <div className="section-header"><h1 className="section-title">Office Bearers</h1></div>
        <Notice tone="error">{error}</Notice>
        {loading ? <Loading /> : !data?.length ? <Empty>Office bearers will be listed here soon.</Empty> : (
          GROUPS.map(([key, label]) => {
            const list = data.filter((p) => p.category === key);
            if (!list.length) return null;
            return (
              <div key={key} style={{ marginBottom: 32 }}>
                <h2 style={{ marginBottom: 14, fontSize: 20 }}>{label}</h2>
                <div className="person-grid">{list.map((p) => <PersonCard key={p.id} p={p} />)}</div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
