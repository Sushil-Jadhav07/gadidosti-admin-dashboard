import { useEffect, useMemo, useState, useCallback } from 'react';
import { Search, Eye, ChevronLeft, ChevronRight, Mail, Phone, Building2 } from 'lucide-react';
import Badge from '../components/Badge';
import Modal from '../components/Modal';
import Toast from '../components/Toast';
import { api, getToken } from '../services/api';

const STATUS_LABELS = { open: 'Open', contacted: 'Contacted', closed: 'Closed' };
const STATUS_OPTIONS = ['open', 'contacted', 'closed'];

export default function Enquiries() {
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState(null);
  const [enquiries, setEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const itemsPerPage = 10;

  const fetchEnquiries = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get('/api/admin/contact?limit=100', getToken());
      if (response.success) {
        setEnquiries(response.data?.enquiries || []);
      } else {
        setError(response.message || 'Failed to load enquiries');
      }
    } catch {
      setError('Network error — could not load enquiries');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchEnquiries(); }, [fetchEnquiries]);

  const filtered = useMemo(() => enquiries.filter((enquiry) => (
    !searchTerm
    || String(enquiry.fullName || '').toLowerCase().includes(searchTerm.toLowerCase())
    || String(enquiry.email || '').toLowerCase().includes(searchTerm.toLowerCase())
    || String(enquiry.phone || '').toLowerCase().includes(searchTerm.toLowerCase())
    || String(enquiry.companyName || '').toLowerCase().includes(searchTerm.toLowerCase())
    || String(enquiry.enquiryType || '').toLowerCase().includes(searchTerm.toLowerCase())
  )), [enquiries, searchTerm]);

  const totalPages = Math.ceil(filtered.length / itemsPerPage) || 1;
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginated = filtered.slice(startIndex, startIndex + itemsPerPage);
  const pageNumbers = useMemo(() => {
    const maxButtons = 5;
    let start = Math.max(1, currentPage - Math.floor(maxButtons / 2));
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [currentPage, totalPages]);

  const handleStatusChange = async (enquiry, status) => {
    if (status === enquiry.status) return;
    setUpdatingStatus(true);
    try {
      const response = await api.patch(`/api/admin/contact/${enquiry.id}/status`, { status }, getToken());
      if (!response.success) throw new Error(response.message || 'Failed to update status');
      const updated = response.data?.enquiry;
      setEnquiries((current) => current.map((item) => (item.id === enquiry.id ? updated : item)));
      setSelected((current) => (current?.id === enquiry.id ? updated : current));
      setToast({ message: 'Enquiry updated', type: 'success' });
    } catch (err) {
      setToast({ message: err.message || 'Failed to update status', type: 'error' });
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h1 className="text-2xl font-poppins font-bold text-secondary">Enquiries</h1>
        <p className="text-sm text-neutral-500 mt-1">Contact form submissions from the GadiDost website</p>
      </div>

      {error && (
        <div className="card p-4 text-sm text-danger flex items-center gap-2">
          <span>{error}</span>
          <button onClick={fetchEnquiries} className="underline">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="card p-10 flex justify-center">
          <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="px-5 pt-4 pb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-poppins font-semibold text-secondary">All Enquiries</h3>
            <div className="relative w-full sm:w-72">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                placeholder="Search by name, email, phone, company..."
                value={searchTerm}
                onChange={(event) => { setSearchTerm(event.target.value); setCurrentPage(1); }}
                className="form-input pl-9 !py-2"
              />
            </div>
          </div>

          <div className="overflow-x-auto mt-3">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Contact</th>
                  <th>Company</th>
                  <th>Type</th>
                  <th>Message</th>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th className="text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((enquiry) => (
                  <tr key={enquiry.id}>
                    <td className="font-medium text-neutral-800 whitespace-nowrap">{enquiry.fullName}</td>
                    <td className="whitespace-nowrap">
                      <div className="text-xs">{enquiry.email}</div>
                      <div className="text-xs text-neutral-500">{enquiry.phone}</div>
                    </td>
                    <td>{enquiry.companyName || '—'}</td>
                    <td className="whitespace-nowrap">{enquiry.enquiryType}</td>
                    <td className="max-w-xs truncate">{enquiry.message}</td>
                    <td className="whitespace-nowrap">{new Date(enquiry.createdAt).toLocaleString('en-IN')}</td>
                    <td><Badge status={STATUS_LABELS[enquiry.status] || enquiry.status} /></td>
                    <td className="text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button onClick={() => setSelected(enquiry)} className="p-1.5 text-primary bg-primary/10 rounded-lg hover:bg-primary/20 transition-colors" title="View Details">
                          <Eye size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {paginated.length === 0 && (
                  <tr><td colSpan={8} className="text-center py-12 text-neutral-400">No enquiries yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between px-5 py-4 border-t border-neutral-100">
            <p className="text-sm text-neutral-500">Showing {currentPage} of {totalPages}</p>
            <div className="flex items-center gap-1">
              <button onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1} className="w-8 h-8 flex items-center justify-center rounded-lg border border-neutral-200 hover:bg-neutral-50 disabled:opacity-40 transition-colors"><ChevronLeft size={16} /></button>
              {pageNumbers.map((page) => (
                <button key={page} onClick={() => setCurrentPage(page)} className={`w-8 h-8 flex items-center justify-center rounded-lg text-sm font-medium transition-colors ${currentPage === page ? 'bg-primary text-white' : 'text-neutral-600 hover:bg-neutral-50 border border-neutral-200'}`}>{page}</button>
              ))}
              <button onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={currentPage === totalPages} className="w-8 h-8 flex items-center justify-center rounded-lg border border-neutral-200 hover:bg-neutral-50 disabled:opacity-40 transition-colors"><ChevronRight size={16} /></button>
            </div>
          </div>
        </div>
      )}

      <Modal isOpen={!!selected} onClose={() => setSelected(null)} title="Enquiry Details" size="md">
        {selected && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                <Mail size={18} className="text-primary" />
              </div>
              <div>
                <h3 className="font-semibold text-secondary">{selected.fullName}</h3>
                <p className="text-xs text-neutral-500">{selected.enquiryType}</p>
              </div>
            </div>
            <div className="bg-neutral-50 rounded-lg p-4 space-y-3 text-sm">
              <div className="flex justify-between"><span className="text-neutral-500">Email</span><a href={`mailto:${selected.email}`} className="font-medium text-primary hover:underline">{selected.email}</a></div>
              <div className="flex justify-between"><span className="text-neutral-500">Phone</span><a href={`tel:${selected.phone}`} className="font-medium text-primary hover:underline flex items-center gap-1"><Phone size={12} />{selected.phone}</a></div>
              {selected.companyName && (
                <div className="flex justify-between"><span className="text-neutral-500">Company</span><span className="font-medium flex items-center gap-1"><Building2 size={12} />{selected.companyName}</span></div>
              )}
              <div className="flex justify-between"><span className="text-neutral-500">Submitted</span><span className="font-medium">{new Date(selected.createdAt).toLocaleString('en-IN')}</span></div>
              <div><span className="text-neutral-500">Message</span><p className="mt-1 text-neutral-700 whitespace-pre-wrap">{selected.message}</p></div>
            </div>

            <div>
              <label className="form-label">Status</label>
              <select
                value={selected.status}
                disabled={updatingStatus}
                onChange={(event) => handleStatusChange(selected, event.target.value)}
                className="form-input"
              >
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>{STATUS_LABELS[status]}</option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2">
              <button onClick={() => setSelected(null)} className="btn-secondary">Close</button>
            </div>
          </div>
        )}
      </Modal>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
