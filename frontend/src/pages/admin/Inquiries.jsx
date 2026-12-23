import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { apiRequest, formatDateTime } from '../../services/api';
import { useApi } from '../../hooks';
import { Empty, Loading, Notice, StatusBadge } from '../../components/ui';

export default function Inquiries() {
  const { reloadOverview } = useOutletContext();
  const list = useApi('/admin/inquiries');
  const [error, setError] = useState('');

  const setStatus = async (inquiry, status) => {
    const previous = list.data;
    setError('');
    list.setData((cur) => (cur || []).map((row) => (row.id === inquiry.id ? { ...row, status } : row)));
    try {
      await apiRequest(`/admin/inquiries/${inquiry.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      reloadOverview();
    } catch (err) {
      list.setData(previous);
      setError(`${err.message} Status reverted.`);
    }
  };

  return (
    <>
      <div className="page-head"><div><h1>Inquiries</h1><p>Messages from the Contact page.</p></div></div>
      <Notice tone="error">{error}</Notice>
      {list.loading ? <Loading /> : !list.data?.length ? <Empty>No inquiries yet.</Empty> : list.data.map((i) => (
        <div className="booking-card" key={i.id}>
          <div className="booking-head"><div><h4>{i.subject || 'Inquiry'}</h4><small style={{ color: 'var(--text-muted)' }}>{i.name}, {i.phone}, {i.email}, {formatDateTime(i.createdAt)}</small></div><StatusBadge status={i.status} /></div>
          <p style={{ fontSize: 14, whiteSpace: 'pre-line' }}>{i.message}</p>
          <div className="btn-row" style={{ marginTop: 8 }}>
            {['open', 'in_progress', 'resolved'].filter((s) => s !== i.status).map((s) => <button key={s} className="btn-outline btn-sm" onClick={() => setStatus(i, s)}>Mark {s.replace('_', ' ')}</button>)}
          </div>
        </div>
      ))}
    </>
  );
}
