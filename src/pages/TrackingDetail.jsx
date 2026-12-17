import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, History, Gauge, Compass, Fuel, BatteryFull, Truck, Link2, Unlink, MapPin, User, Lock, ShieldAlert, ShieldCheck, Phone, Pencil } from 'lucide-react';
import Badge from '../components/Badge';
import MapView from '../components/MapView';
import Toast from '../components/Toast';
import Modal from '../components/Modal';
import { api, getToken, getStoredAuth } from '../services/api';
import { buildTruckIcon } from '../lib/truckIcon';

const POLL_INTERVAL_MS = 15000;
const TRUCK_IMAGE = '/truck/truck-marker.png';

function statusLabel(status) {
  return status === 'online' ? 'Available' : 'Offline';
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Vendor sends enum-ish values as camelCase ("lowBattery") or snake_case
// ("In_Motion") depending on the field — normalize both into "Low Battery" / "In Motion".
function humanize(value) {
  return String(value)
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

// Bolt GPS reports distance in meters — raw values like 20300806.61 aren't
// readable, so every distance-ish field is shown in km instead.
function formatKm(value) {
  return `${(Number(value) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} km`;
}

function formatYesNo(value) {
  return value === true || value === 'true' || value === 1 || value === '1' ? 'Yes' : 'No';
}

function formatSpeed(value) {
  if (value == null || value === '') return '—';
  return `${Math.round(Number(value))} km/hr`;
}

// GadiDost's own computed fields (odometer, todayKm) are already plain km, unlike the raw
// vendor fields above (totalDistance etc., which are in meters — see formatKm) — kept separate
// so the two never get double-converted by mistake.
function formatKmValue(value) {
  if (value == null) return '—';
  return `${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 1 })} km`;
}

// Compact grid of small tiles instead of tall stacked key/value rows — the same data used to
// take 5 separate full-width cards, each several hundred px tall, forcing a lot of scrolling
// just to see fields most devices don't even report anyway (a lot of these come back empty).
const FIELD_GROUPS = [
  {
    title: 'Identity',
    fields: [
      ['deviceId', 'Device ID'],
      ['name', 'Tracker Name'],
      ['deviceImei', 'Vehicle IMEI'],
      ['type', 'Vehicle Type'],
      ['phone', 'Tracker Phone'],
      ['status', 'Connection Status'],
      ['vehicle_status', 'Vehicle Status'],
    ],
  },
  {
    title: 'Motion',
    fields: [
      ['speed', 'Speed (km/hr)'],
      ['course', 'Heading (degrees)'],
      ['ignition', 'Ignition'],
      ['armed', 'Armed'],
      ['valid', 'GPS Fix Valid'],
    ],
  },
  {
    title: 'Power & Sensors',
    fields: [
      ['batteryLevel', 'Battery Level'],
      ['external_power', 'External Power'],
      ['ac', 'AC'],
      ['fuel', 'Fuel'],
      ['soc', 'State of Charge'],
      ['temperature', 'Temperature'],
      ['alarm', 'Alarm'],
    ],
  },
  {
    title: 'Distance & Location',
    fields: [
      ['totalDistance', 'Total Distance'],
      ['daily_distance', 'Daily Distance'],
      ['prevOdometer', 'Previous Odometer'],
      // Reverse-geocoded address (already computed server-side, same field the Fleet Data card
      // above shows) instead of raw coordinates — nobody reading this grid wants a lat/lng pair.
      ['address', 'Location'],
    ],
  },
  {
    title: 'History & Meta',
    fields: [
      ['harshAccelerationHistory', 'Harsh Acceleration Events'],
      ['harshBrakingHistory', 'Harsh Braking Events'],
      ['region', 'Region'],
      ['dealer', 'Dealer'],
      ['posId', 'Position ID'],
      ['deviceFixTime', 'Last GPS Fix'],
      ['deviceTime', 'Device Time'],
      ['lastUpdate', 'Last Server Update'],
    ],
  },
];

const KM_FIELDS = new Set(['totalDistance', 'daily_distance', 'prevOdometer']);
const YES_NO_FIELDS = new Set(['armed', 'valid']);
const HUMANIZED_FIELDS = new Set(['alarm', 'vehicle_status']);
const DATE_FIELDS = new Set(['lastUpdate', 'deviceFixTime', 'deviceTime']);
const HISTORY_FIELDS = new Set(['harshAccelerationHistory', 'harshBrakingHistory']);

function formatFieldValue(key, value) {
  if (HISTORY_FIELDS.has(key)) return Array.isArray(value) && value.length ? `${value.length} event${value.length === 1 ? '' : 's'}` : 'None';
  if (value == null || value === '') return '—';
  if (key === 'ignition') return value === true || value === 'true' ? 'On' : value === false || value === 'false' ? 'Off' : '—';
  if (key === 'speed') return formatSpeed(value);
  if (YES_NO_FIELDS.has(key)) return formatYesNo(value);
  if (DATE_FIELDS.has(key)) return formatDateTime(value);
  if (KM_FIELDS.has(key)) return formatKm(value);
  if (key === 'batteryLevel') return `${value}%`;
  if (key === 'latitude' || key === 'longitude') return Number(value).toFixed(6);
  if (key === 'status') return statusLabel(value);
  if (HUMANIZED_FIELDS.has(key)) return humanize(value);
  return String(value);
}

// Top-of-page highlights so the most-checked values (speed, ignition, fuel, last update) are
// visible immediately without scrolling into the full field grid below.
function QuickStat({ icon: Icon, label, value }) {
  return (
    <div className="card p-3 flex items-center gap-3">
      <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
        <Icon size={16} className="text-primary" />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] text-neutral-400 leading-none">{label}</p>
        <p className="text-sm font-semibold text-secondary mt-1 truncate">{value}</p>
      </div>
    </div>
  );
}

export default function TrackingDetail() {
  const { imei } = useParams();
  const navigate = useNavigate();
  // gps_owner accounts can see which truck a device is linked to, but the backend now rejects
  // the link-truck call from that role outright (fleet-wide device linking is admin/staff only,
  // separate from which devices a gps_owner is allowed to SEE at all — see Users.jsx's Device
  // Access editor) — hide the edit controls rather than showing a button that would just 403.
  const canLinkTruck = getStoredAuth()?.user?.role !== 'gps_owner';
  const [device, setDevice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [regInput, setRegInput] = useState('');
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [toast, setToast] = useState(null);
  // null | 'on' | 'off' — which confirmation dialog (if any) is open. Separate from
  // `immobilizing` since the dialog can be open while nothing is in flight yet.
  const [confirmImmobilize, setConfirmImmobilize] = useState(null);
  const [immobilizing, setImmobilizing] = useState(false);
  const [editOdometer, setEditOdometer] = useState(false);
  const [odometerInput, setOdometerInput] = useState('');
  const [odometerSaving, setOdometerSaving] = useState(false);
  const [odometerError, setOdometerError] = useState('');
  const [editDevice, setEditDevice] = useState(false);
  const [deviceNameInput, setDeviceNameInput] = useState('');
  const [devicePhoneInput, setDevicePhoneInput] = useState('');
  const [deviceSaving, setDeviceSaving] = useState(false);
  const [deviceError, setDeviceError] = useState('');

  const fetchDevice = useCallback(async ({ silent } = {}) => {
    if (!silent) setLoading(true);
    if (!silent) setError('');
    try {
      const res = await api.get(`/api/tracking/devices/imei/${imei}`, getToken());
      if (res.success) {
        // The endpoint wraps the device in an array (`data.device: [ {...} ]`) even
        // though it's always a single device for a given IMEI — unwrap it here so the
        // rest of the component can keep treating `device` as a plain object.
        const raw = res.data.device;
        setDevice(Array.isArray(raw) ? raw[0] || null : raw);
        setError('');
      } else if (!silent) {
        setError(res.message || 'Device not found');
      }
    } catch {
      if (!silent) setError('Network error — could not load this device');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [imei]);

  useEffect(() => {
    fetchDevice();
    const interval = setInterval(() => fetchDevice({ silent: true }), POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [fetchDevice]);

  // Only resyncs the input from the server on the IMEI actually changing (not on every silent
  // poll) — otherwise a change the admin is mid-typing would get overwritten by the next poll
  // tick before they finish.
  useEffect(() => {
    setRegInput(device?.truckRegistration || '');
  }, [imei]);

  const handleLinkTruck = async () => {
    setLinking(true);
    setLinkError('');
    try {
      const res = await api.patch(`/api/tracking/devices/${imei}/link-truck`, { registration: regInput.trim() }, getToken());
      if (!res.success) throw new Error(res.message || 'Failed to link device');
      setDevice((current) => (current ? { ...current, truckRegistration: res.data?.truck?.registration || null, truckId: res.data?.truck?.id || null } : current));
      setToast({ message: res.data?.truck ? 'Device linked to truck' : 'Device unlinked', type: 'success' });
    } catch (err) {
      setLinkError(err.message || 'Failed to link device');
    } finally {
      setLinking(false);
    }
  };

  const handleUnlinkTruck = async () => {
    setRegInput('');
    setLinking(true);
    setLinkError('');
    try {
      const res = await api.patch(`/api/tracking/devices/${imei}/link-truck`, { registration: '' }, getToken());
      if (!res.success) throw new Error(res.message || 'Failed to unlink device');
      setDevice((current) => (current ? { ...current, truckRegistration: null, truckId: null } : current));
      setToast({ message: 'Device unlinked', type: 'success' });
    } catch (err) {
      setLinkError(err.message || 'Failed to unlink device');
    } finally {
      setLinking(false);
    }
  };

  // Safety-critical — real engine cut/release on whatever truck this device is on. The backend
  // tells us plainly whether anything was actually sent (200 "sent") or not (501 if the vendor
  // command API isn't configured yet, 403 if Roadcast hasn't enabled it for this account, 409/502
  // for a device with no position / offline) — every case surfaces res.message via the toast
  // rather than assuming success.
  const handleImmobilize = async () => {
    const action = confirmImmobilize;
    if (!action) return;
    setImmobilizing(true);
    try {
      const res = await api.post(`/api/tracking/devices/${imei}/immobilize`, { action }, getToken());
      if (!res.success) throw new Error(res.message || 'Immobilize request failed');
      setToast({ message: res.message || 'Immobilize command sent', type: 'success' });
      setConfirmImmobilize(null);
      fetchDevice({ silent: true });
    } catch (err) {
      setToast({ message: err.message || 'Immobilize request failed', type: 'error' });
    } finally {
      setImmobilizing(false);
    }
  };

  // The vendor's own odometer reading is sometimes wrong (e.g. after a device swap/reset) — this
  // sends an admin-corrected absolute value, which the backend stores as an offset on top of
  // whatever the vendor keeps reporting (see GpsOdometerOverrideModel), not a one-time overwrite.
  const handleSetOdometer = async () => {
    const value = Number(odometerInput);
    if (!odometerInput.trim() || !Number.isFinite(value) || value < 0) {
      setOdometerError('Enter a valid, non-negative number');
      return;
    }
    setOdometerSaving(true);
    setOdometerError('');
    try {
      const res = await api.patch(`/api/tracking/devices/${imei}/odometer`, { odometer_km: value }, getToken());
      if (!res.success) throw new Error(res.message || 'Failed to update odometer');
      setDevice((current) => (current ? { ...current, odometer: res.data?.odometer_km ?? value, odometerOverridden: true } : current));
      setToast({ message: 'Odometer updated', type: 'success' });
      setEditOdometer(false);
    } catch (err) {
      setOdometerError(err.message || 'Failed to update odometer');
    } finally {
      setOdometerSaving(false);
    }
  };

  // Corrects the tracker's display name/phone when the vendor's own value is wrong or
  // inconsistently formatted (e.g. "HR 63D 0385" vs "HR63D2758") — a plain text replacement
  // (gps_device_overrides), unlike odometer's offset. Either field alone is a valid submit.
  const handleSetDeviceOverride = async () => {
    const name = deviceNameInput.trim();
    const phone = devicePhoneInput.trim();
    if (!name && !phone) {
      setDeviceError('Enter a name and/or phone number');
      return;
    }
    setDeviceSaving(true);
    setDeviceError('');
    try {
      const res = await api.patch(`/api/tracking/devices/${imei}/override`, {
        display_name: name || undefined, display_phone: phone || undefined,
      }, getToken());
      if (!res.success) throw new Error(res.message || 'Failed to update device');
      setDevice((current) => (current ? {
        ...current,
        name: res.data?.display_name || current.name,
        phone: res.data?.display_phone || current.phone,
        nameOverridden: !!res.data?.display_name || current.nameOverridden,
        phoneOverridden: !!res.data?.display_phone || current.phoneOverridden,
      } : current));
      setToast({ message: 'Device updated', type: 'success' });
      setEditDevice(false);
    } catch (err) {
      setDeviceError(err.message || 'Failed to update device');
    } finally {
      setDeviceSaving(false);
    }
  };

  const marker = device && device.latitude != null && device.longitude != null
    ? [{ id: device.deviceImei, position: { lat: Number(device.latitude), lng: Number(device.longitude) }, iconUrl: buildTruckIcon(device.course), title: device.name }]
    : [];

  return (
    <div className="space-y-4 animate-fade-in">
      <button onClick={() => navigate('/tracking')} className="flex items-center gap-1.5 text-sm text-neutral-500 hover:text-secondary transition-colors">
        <ArrowLeft size={15} /> Back to Live Tracking
      </button>

      {error && (
        <div className="card p-4 text-sm text-danger flex items-center gap-2">
          <span>{error}</span>
          <button onClick={() => fetchDevice()} className="underline">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="card p-10 flex justify-center">
          <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
        </div>
      ) : device ? (
        <>
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-primary/10 rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden">
              <img src={TRUCK_IMAGE} alt="" className="w-11 h-11 object-contain" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-poppins font-bold text-secondary truncate">{device.name || 'Unnamed device'}</h1>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <Badge status={statusLabel(device.status)} />
                <span className="text-xs text-neutral-400 font-mono">{device.deviceImei}</span>
                {device.nameOverridden && <span className="text-[10px] text-neutral-400">(name corrected)</span>}
                <div className="ml-auto flex items-center gap-2 flex-shrink-0">
                  {(device.driver?.phone || device.phone) && (
                    <a
                      href={`tel:${device.driver?.phone || device.phone}`}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary text-white text-xs font-bold hover:bg-primary/90 transition-colors"
                    >
                      <Phone size={12} /> Call
                    </a>
                  )}
                  {canLinkTruck && (
                    <button
                      onClick={() => { setDeviceNameInput(device.name || ''); setDevicePhoneInput(device.phone || ''); setEditDevice(true); }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 text-neutral-600 text-xs font-bold hover:border-primary hover:text-primary transition-colors"
                    >
                      <Pencil size={12} /> Edit
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {device.source === 'cached' && (
            <div className="card p-4 text-sm text-amber-700 bg-amber-50 border border-amber-200 flex items-center gap-2">
              <History size={16} className="flex-shrink-0" />
              <span>Live tracking is unavailable right now — showing the last known position{device.lastSeenAt ? `, from ${formatDateTime(device.lastSeenAt)}` : ''}.</span>
            </div>
          )}

          {/* Where/since-when the truck has been sitting still — only present when the backend's
              getCurrentStopInfo found the vehicle is presently idle (see its own comment for why
              durationSec can legitimately read as a conservative underestimate on a device that's
              gone quiet while parked). Absent entirely while moving. */}
          {device.currentStop && (
            <div className="card p-4 text-sm bg-neutral-50 border border-neutral-100 flex items-start gap-2">
              <MapPin size={16} className="flex-shrink-0 text-neutral-400 mt-0.5" />
              <span className="text-neutral-600">
                Stopped at <span className="font-medium text-secondary">{device.currentStop.address || `${device.currentStop.lat}, ${device.currentStop.lng}`}</span>
                {' '}since {formatDateTime(device.currentStop.since)}
                {device.currentStop.durationSec > 0 ? ` (${Math.round(device.currentStop.durationSec / 60)} min)` : ''}
              </span>
            </div>
          )}

          {/* Quick stats — the four fields people actually check first, no scrolling needed */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <QuickStat icon={Gauge} label="Speed" value={formatSpeed(device.speed)} />
            <QuickStat icon={Compass} label="Heading" value={device.course != null ? `${device.course}°` : '—'} />
            <QuickStat icon={Fuel} label="Ignition" value={formatFieldValue('ignition', device.ignition)} />
            <QuickStat icon={BatteryFull} label="Last Update" value={formatDateTime(device.lastUpdate)} />
          </div>

          {/* Linked truck — devices have no concept of "our trucks" on the vendor side at all;
              this is the only place that link is set or shown. Plain registration-number text
              lookup rather than a full truck picker, since gps_owner accounts never get access
              to the Trucks page to browse one. */}
          <div className="card p-4">
            <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wide mb-3 flex items-center gap-1.5">
              <Truck size={13} /> Linked Truck
            </p>
            {canLinkTruck ? (
              <>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={regInput}
                    onChange={(e) => setRegInput(e.target.value)}
                    placeholder="e.g. MH12AB1234"
                    className="form-input flex-1 font-mono uppercase"
                  />
                  <button
                    onClick={handleLinkTruck}
                    disabled={linking || !regInput.trim()}
                    className="btn-primary !py-2 text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Link2 size={14} /> {device.truckRegistration ? 'Change' : 'Link'}
                  </button>
                  {device.truckRegistration && (
                    <button
                      onClick={handleUnlinkTruck}
                      disabled={linking}
                      className="btn-secondary !py-2 text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Unlink size={14} /> Unlink
                    </button>
                  )}
                </div>
                {linkError && <p className="text-xs text-danger mt-2">{linkError}</p>}
              </>
            ) : null}
            <p className="text-xs text-neutral-400 mt-2">
              {device.truckRegistration
                ? `Currently linked to ${device.truckRegistration}.`
                : canLinkTruck
                  ? 'Not linked to any truck yet — enter its registration number above.'
                  : 'Not linked to any truck yet.'}
            </p>
          </div>

          {/* GadiDost-computed fields — address (reverse-geocoded, cached server-side), driver
              (from the linked truck), today's distance and lifetime odometer (from our own
              gps_position_history, not the raw vendor fields in the grid below), fuel % (only
              ever populated if a fuel sensor is actually fitted — most devices show "—"), and
              whether the engine is currently immobilized, with an Immobilize/Release action —
              real once the backend's Roadcast v2 integration is configured, otherwise a clear
              501 surfaced via the toast rather than a false success. */}
          <div className="card p-4">
            <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wide mb-3">Fleet Data</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
              <div className="bg-neutral-50 rounded-lg px-3 py-2 col-span-2">
                <p className="text-[10px] text-neutral-400 leading-none flex items-center gap-1"><MapPin size={10} /> Address</p>
                <p className="text-sm font-medium text-secondary mt-1.5 truncate" title={device.address || ''}>{device.address || '—'}</p>
              </div>
              <div className="bg-neutral-50 rounded-lg px-3 py-2">
                <p className="text-[10px] text-neutral-400 leading-none flex items-center gap-1"><User size={10} /> Driver</p>
                <p className="text-sm font-medium text-secondary mt-1.5 truncate" title={device.driver?.phone || ''}>{device.driver?.name || '—'}</p>
              </div>
              <div className="bg-neutral-50 rounded-lg px-3 py-2">
                <p className="text-[10px] text-neutral-400 leading-none flex items-center gap-1"><Lock size={10} /> Immobilized</p>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <p className={`text-sm font-medium ${device.immobilized ? 'text-danger' : 'text-secondary'}`}>{device.immobilized ? 'Yes' : 'No'}</p>
                  <button
                    onClick={() => setConfirmImmobilize(device.immobilized ? 'off' : 'on')}
                    className="text-[11px] font-medium text-primary hover:underline flex-shrink-0"
                  >
                    {device.immobilized ? 'Release' : 'Immobilize'}
                  </button>
                </div>
              </div>
              <div className="bg-neutral-50 rounded-lg px-3 py-2">
                <p className="text-[10px] text-neutral-400 leading-none">Today's Distance</p>
                <p className="text-sm font-medium text-secondary mt-1.5">{formatKmValue(device.todayKm)}</p>
              </div>
              <div className="bg-neutral-50 rounded-lg px-3 py-2">
                <p className="text-[10px] text-neutral-400 leading-none">Odometer</p>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <p className="text-sm font-medium text-secondary truncate" title={device.odometerOverridden ? 'Manually corrected by an admin' : ''}>
                    {formatKmValue(device.odometer)}{device.odometerOverridden ? ' *' : ''}
                  </p>
                  {canLinkTruck && (
                    <button
                      onClick={() => { setOdometerInput(device.odometer != null ? String(device.odometer) : ''); setEditOdometer(true); }}
                      className="text-[11px] font-medium text-primary hover:underline flex-shrink-0"
                    >
                      Edit
                    </button>
                  )}
                </div>
              </div>
              <div className="bg-neutral-50 rounded-lg px-3 py-2">
                <p className="text-[10px] text-neutral-400 leading-none">Fuel Level</p>
                <p className="text-sm font-medium text-secondary mt-1.5">{device.fuelPct != null ? `${device.fuelPct}%` : '—'}</p>
              </div>
              <div className="bg-neutral-50 rounded-lg px-3 py-2">
                <p className="text-[10px] text-neutral-400 leading-none">Voltage</p>
                <p className="text-sm font-medium text-secondary mt-1.5">{device.voltage != null ? `${device.voltage.toFixed(1)} V` : '—'}</p>
              </div>
            </div>
          </div>

          {/* Map — full width, modest height, so it doesn't push the details far down the page */}
          <div className="card p-2 overflow-hidden">
            {marker.length ? (
              <MapView markers={marker} height="360px" />
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 bg-neutral-50 rounded-xl" style={{ height: '360px' }}>
                <img src={TRUCK_IMAGE} alt="" className="w-20 h-20 object-contain opacity-50" />
                <p className="text-sm text-neutral-500">No location reported yet for this device.</p>
              </div>
            )}
          </div>

          {/* Full details — compact tile grid instead of tall stacked lists, grouped under a
              small section label so it's still scannable, not a wall of numbers. */}
          <div className="card p-4">
            <p className="text-xs font-semibold text-neutral-400 uppercase tracking-wide mb-4">Device Details</p>
            <div className="space-y-5">
              {FIELD_GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="text-[11px] font-semibold text-primary uppercase tracking-wide mb-2">{group.title}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {group.fields.map(([key, label]) => (
                      <div key={key} className="bg-neutral-50 rounded-lg px-3 py-2">
                        <p className="text-[10px] text-neutral-400 leading-none truncate">{label}</p>
                        <p className="text-sm font-medium text-secondary mt-1.5 truncate">{formatFieldValue(key, device[key])}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        // Shouldn't normally happen (a failed/empty fetch sets `error` above instead) — but
        // rendering nothing here previously meant the whole page looked silently blank with no
        // way to tell what went wrong. Always show something actionable instead.
        <div className="card p-10 flex flex-col items-center justify-center gap-3 text-center">
          <p className="text-sm text-neutral-500">Couldn't load this device's details.</p>
          <button onClick={() => fetchDevice()} className="text-sm text-primary underline">Retry</button>
        </div>
      )}

      <Modal
        isOpen={editDevice}
        onClose={() => { setEditDevice(false); setDeviceError(''); }}
        title="Correct tracker name/phone"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600">
            Overrides what's shown everywhere for this device when the GPS vendor's own value is
            wrong or inconsistently formatted. Leave a field blank to leave it unchanged.
          </p>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 uppercase tracking-wide mb-1.5">Display Name</label>
            <input
              type="text"
              value={deviceNameInput}
              onChange={(e) => setDeviceNameInput(e.target.value)}
              className="form-input w-full"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 uppercase tracking-wide mb-1.5">Phone Number</label>
            <input
              type="text"
              value={devicePhoneInput}
              onChange={(e) => setDevicePhoneInput(e.target.value)}
              className="form-input w-full"
            />
          </div>
          {deviceError && <p className="text-xs text-danger">{deviceError}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => { setEditDevice(false); setDeviceError(''); }} className="btn-secondary" disabled={deviceSaving}>Cancel</button>
            <button onClick={handleSetDeviceOverride} disabled={deviceSaving} className="btn-primary disabled:opacity-50">
              {deviceSaving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={editOdometer}
        onClose={() => { setEditOdometer(false); setOdometerError(''); }}
        title="Correct odometer"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600">
            Enter the vehicle's real current odometer reading (in km). This is applied as a
            correction on top of the GPS vendor's own reading — it will stay correct as that
            reading keeps climbing, it doesn't just overwrite it once.
          </p>
          <div>
            <label className="block text-xs font-semibold text-neutral-600 uppercase tracking-wide mb-1.5">Odometer (km)</label>
            <input
              type="number"
              min="0"
              step="0.1"
              value={odometerInput}
              onChange={(e) => setOdometerInput(e.target.value)}
              className="form-input w-full"
              autoFocus
            />
          </div>
          {odometerError && <p className="text-xs text-danger">{odometerError}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => { setEditOdometer(false); setOdometerError(''); }} className="btn-secondary" disabled={odometerSaving}>Cancel</button>
            <button onClick={handleSetOdometer} disabled={odometerSaving} className="btn-primary disabled:opacity-50">
              {odometerSaving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={!!confirmImmobilize}
        onClose={() => setConfirmImmobilize(null)}
        title={confirmImmobilize === 'on' ? 'Immobilize vehicle' : 'Release vehicle'}
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 flex items-start gap-2">
            {confirmImmobilize === 'on' ? <ShieldAlert size={16} className="text-danger mt-0.5 flex-shrink-0" /> : <ShieldCheck size={16} className="text-primary mt-0.5 flex-shrink-0" />}
            <span>
              {confirmImmobilize === 'on'
                ? 'This will cut the engine on a real truck. Only do this if you are certain the vehicle is safely stopped.'
                : 'This will release the engine, allowing the vehicle to be driven again.'}
            </span>
          </p>
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmImmobilize(null)} className="btn-secondary" disabled={immobilizing}>Cancel</button>
            <button
              onClick={handleImmobilize}
              disabled={immobilizing}
              className={`disabled:opacity-50 ${confirmImmobilize === 'on' ? 'btn-danger' : 'btn-primary'}`}
            >
              {immobilizing ? 'Sending...' : confirmImmobilize === 'on' ? 'Immobilize' : 'Release'}
            </button>
          </div>
        </div>
      </Modal>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
