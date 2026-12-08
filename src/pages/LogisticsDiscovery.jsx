import { useRef, useState } from 'react';
import { useJsApiLoader, Autocomplete } from '@react-google-maps/api';
import { Search, MapPin, Phone, Globe, Star, Building2, AlertTriangle, LocateFixed } from 'lucide-react';
import { api, getToken } from '../services/api';
import { GOOGLE_MAPS_SCRIPT_ID, GOOGLE_MAPS_LIBRARIES } from '../lib/googleMaps';

// Keys match the backend's exact category whitelist (gadidosti-backend's
// src/constants/logisticsCategories.js) — free text is never sent, only these keys (or
// omitted, which searches both).
const CATEGORIES = [
  { key: '', label: 'Both' },
  { key: 'goods_transport_broker', label: 'Goods Transport Brokers' },
  { key: 'logistics_company', label: 'Logistics Companies' },
];
const CATEGORY_LABELS = { goods_transport_broker: 'Goods Transport Broker', logistics_company: 'Logistics Company' };

function ResultCard({ item }) {
  const { name, category, address, phone, internationalPhone, phoneAvailable, websiteUrl, mapsUrl, rating, reviewCount, openNow, businessStatus, distanceKm } = item;
  const callNumber = internationalPhone || phone;

  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-poppins font-semibold text-secondary text-sm truncate">{name}</p>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-full mt-1">
            <Building2 size={11} /> {CATEGORY_LABELS[category] || category}
          </span>
          {address && <p className="text-xs text-neutral-500 mt-1.5 flex items-start gap-1"><MapPin size={11} className="flex-shrink-0 mt-0.5" />{address}</p>}
        </div>
        {distanceKm != null && (
          <span className="flex-shrink-0 text-xs font-bold text-neutral-600 bg-neutral-100 px-2 py-1 rounded-full whitespace-nowrap">{distanceKm} km</span>
        )}
      </div>

      <div className="flex items-center flex-wrap gap-2 mt-2">
        {rating != null && (
          <span className="flex items-center gap-1 text-xs font-semibold text-amber-600">
            <Star size={11} className="fill-amber-400 text-amber-400" />
            {rating.toFixed(1)}{reviewCount != null && <span className="text-neutral-400 font-normal">({reviewCount})</span>}
          </span>
        )}
        {businessStatus === 'CLOSED_TEMPORARILY' ? (
          <span className="text-xs font-semibold text-danger">Temporarily closed</span>
        ) : openNow != null ? (
          <span className={`text-xs font-semibold ${openNow ? 'text-tertiary' : 'text-danger'}`}>{openNow ? 'Open now' : 'Closed now'}</span>
        ) : null}
      </div>

      <div className="flex items-center gap-2 mt-3 pt-3 border-t border-neutral-100">
        {phoneAvailable ? (
          <a href={`tel:${callNumber}`} className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-primary text-white text-xs font-bold hover:bg-primary/90 transition-colors">
            <Phone size={13} /> Call
          </a>
        ) : (
          <span className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-neutral-100 text-neutral-400 text-xs font-semibold">No phone listed</span>
        )}
        {websiteUrl ? (
          <a href={websiteUrl} target="_blank" rel="noreferrer" className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border border-neutral-200 text-neutral-700 text-xs font-bold hover:border-primary hover:text-primary transition-colors">
            <Globe size={13} /> Website
          </a>
        ) : mapsUrl ? (
          <a href={mapsUrl} target="_blank" rel="noreferrer" className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border border-neutral-200 text-neutral-700 text-xs font-bold hover:border-primary hover:text-primary transition-colors">
            <MapPin size={13} /> Maps
          </a>
        ) : null}
      </div>
    </div>
  );
}

export default function LogisticsDiscovery() {
  const { isLoaded } = useJsApiLoader({ id: GOOGLE_MAPS_SCRIPT_ID, googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY, libraries: GOOGLE_MAPS_LIBRARIES });
  const autocompleteRef = useRef(null);

  // City mode is the default — same reasoning as the admin's Mechanics page being address-
  // driven: an admin works from a desk. "Near address" uses the same Places Autocomplete input
  // as Mechanics, for a location-mode search instead of typing a bare city name.
  const [mode, setMode] = useState('city');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [coords, setCoords] = useState(null);
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [searched, setSearched] = useState(false);

  const onPlaceChanged = () => {
    const place = autocompleteRef.current?.getPlace();
    const location = place?.geometry?.location;
    if (!location) return;
    setCoords({ lat: location.lat(), lng: location.lng() });
    setAddress(place.formatted_address || place.name || '');
  };

  const search = async () => {
    if (mode === 'city' && !city.trim()) {
      setError('Enter a city to search.');
      return;
    }
    if (mode === 'location' && !coords) {
      setError('Pick an address from the suggestions first.');
      return;
    }
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      const query = new URLSearchParams();
      if (category) query.set('category', category);
      if (mode === 'city') {
        query.set('city', city.trim());
      } else {
        query.set('latitude', String(coords.lat));
        query.set('longitude', String(coords.lng));
        query.set('radius_km', '50');
      }
      const response = await api.get(`/api/logistics/nearby?${query.toString()}`, getToken());
      if (response.success) {
        setResult(response.data);
      } else {
        setError(response.message || 'Could not search right now.');
      }
    } catch {
      setError('Network error — could not search right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h1 className="text-2xl font-poppins font-bold text-secondary">Logistics Discovery</h1>
        <p className="text-sm text-neutral-500 mt-1">Find goods transport brokers and logistics companies — live Google Places search</p>
      </div>

      <div className="card p-5">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Search size={18} className="text-primary" />
          </div>
          <p className="text-sm font-semibold text-secondary">Search</p>
        </div>

        <div className="flex gap-1.5">
          {[{ key: 'city', label: 'By City' }, { key: 'location', label: 'Near Address' }].map((m) => (
            <button
              key={m.key}
              onClick={() => { setMode(m.key); setError(''); }}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                mode === m.key ? 'bg-primary text-white border-primary' : 'bg-white text-neutral-600 border-neutral-200 hover:border-primary hover:text-primary'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-col sm:flex-row gap-2">
          {mode === 'city' ? (
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && search()}
              placeholder="e.g. Nagpur"
              className="form-input flex-1"
            />
          ) : isLoaded ? (
            <Autocomplete onLoad={(a) => { autocompleteRef.current = a; }} onPlaceChanged={onPlaceChanged}>
              <input
                type="text"
                value={address}
                onChange={(e) => { setAddress(e.target.value); setCoords(null); }}
                placeholder="Type an address and pick a suggestion..."
                className="form-input flex-1"
              />
            </Autocomplete>
          ) : (
            <input disabled placeholder="Loading Google Maps..." className="form-input flex-1 opacity-50" />
          )}
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="form-input sm:w-auto"
          >
            {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
          <button
            onClick={search}
            disabled={loading}
            className="px-5 py-2.5 rounded-lg bg-primary text-white text-sm font-bold hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5 flex-shrink-0"
          >
            <Search size={15} /> Search
          </button>
        </div>
        {mode === 'location' && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-neutral-400"><LocateFixed size={12} /> Searches within 50 km of the picked address.</p>
        )}
      </div>

      {loading && (
        <div className="card p-12 flex flex-col items-center gap-3 text-neutral-400">
          <div className="w-7 h-7 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
          <p className="text-sm">Searching...</p>
        </div>
      )}

      {!loading && error && (
        <div className="card p-8 text-center">
          <AlertTriangle className="mx-auto mb-2 text-danger" size={24} />
          <p className="text-sm text-neutral-600">{error}</p>
        </div>
      )}

      {!loading && !error && result && (
        <>
          <div className="flex items-center justify-between px-1">
            <p className="text-xs text-neutral-500">
              {result.total} {result.total === 1 ? 'result' : 'results'}
              {result.searchMode === 'city' ? ` in ${result.city}` : ` within ${result.radiusKm} km`}
            </p>
            <p className="text-[10px] font-semibold text-neutral-400">via Google Maps</p>
          </div>
          {result.disclaimer && <p className="text-[11px] text-neutral-400 px-1 -mt-2">{result.disclaimer}</p>}

          {result.results.length === 0 ? (
            <div className="card p-10 text-center text-neutral-400">No results found. Try a different city, address or category.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {result.results.map((item) => <ResultCard key={item.placeId} item={item} />)}
            </div>
          )}
        </>
      )}

      {!loading && !error && !searched && (
        <div className="card p-10 text-center text-neutral-400">
          <Search size={26} className="mx-auto mb-2 opacity-30" />
          Enter a city (or switch to Near Address) and search to find transport brokers and logistics companies.
        </div>
      )}
    </div>
  );
}
