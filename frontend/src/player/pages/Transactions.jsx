import { useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useApi } from '../../hooks';
import Icon from '../../components/icons';
import { Alert, Pagination } from '../../components/ui';
import { TX_LABELS } from '../../format';
import { EmptyState, PlayerPageHeader, VirtualNotice } from '../shared';
import { TxRow } from './Wallet';

export default function Transactions() {
  const [params, setParams] = useSearchParams();
  const type = params.get('type') || '';
  const page = Number(params.get('page')) || 1;
  const { data, error, loading } = useApi(() => api('/wallet/transactions', { query: { type, page, limit: 20 } }), [type, page]);
  const rows = data?.transactions || [];
  const set = (next) => setParams(Object.fromEntries(Object.entries({ type, page, ...next }).filter(([k, v]) => v && !(k === 'page' && v === 1))), { replace: true });

  return (
    <div className="stack">
      <PlayerPageHeader
        icon="history"
        title="Transaction History"
        subtitle="Every change to your points balance."
        crumbs={[{ to: '/play/wallet', label: 'Wallet' }, { label: 'Transactions' }]}
      >
        <select value={type} onChange={(e) => set({ type: e.target.value, page: 1 })} aria-label="Filter by activity">
          <option value="">All activity</option>
          {Object.entries(TX_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </PlayerPageHeader>

      <section className="card flush">
        <div className="card-header">
          <h2><Icon name="list" size={22} />{type ? TX_LABELS[type] : 'All activity'}</h2>
          {data?.pagination && <span className="small muted">{data.pagination.total} entries</span>}
        </div>
        <Alert error={error} />
        <div className={loading ? 'loading-fade' : ''}>
          {!loading && rows.length === 0 && <EmptyState icon="history" title="Nothing here yet">Points you receive or spend will be listed here.</EmptyState>}
          {rows.map((t) => <TxRow key={t._id} t={t} />)}
          <Pagination pagination={data?.pagination} onPage={(p) => set({ page: p })} />
        </div>
      </section>
      <VirtualNotice compact />
    </div>
  );
}
