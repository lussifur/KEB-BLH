import { useApi } from '../hooks';
import { Empty, Loading, Notice } from '../components/ui';
import { COMPANIES } from '../data/companies';
import { PersonCard } from './OfficeBearers';

const GROUPS = [['chairperson', 'Chairpersons'], ['managing_director', 'Managing Directors'], ['other', 'Other Officials']];

export default function Officials() {
  const { data, loading, error } = useApi('/officials');
  return (
    <section className="section">
      <div className="container">
        <div className="section-header">
          <h1 className="section-title">Power-Sector Officials</h1>
          <p className="section-desc">Chairpersons, Managing Directors and senior officials of the Karnataka power companies.</p>
        </div>
        <div className="company-list" style={{ marginBottom: 30 }}>
          {COMPANIES.map((c) => (
            <div className="company-card" key={c.short}>
              <div className="c-short">{c.short}</div>
              <a className="c-kn" href={c.url} target="_blank" rel="noopener noreferrer">{c.kannada}</a>
            </div>
          ))}
        </div>
        <Notice tone="error">{error}</Notice>
        {loading ? <Loading /> : !data?.length ? <Empty>The officials directory will be published here soon.</Empty> : (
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
