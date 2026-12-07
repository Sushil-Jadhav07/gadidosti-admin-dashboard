import { useRef, useState } from 'react';
import { useJsApiLoader, Autocomplete } from '@react-google-maps/api';
import { Wrench, Search, MapPin, Phone, Star, Clock, Navigation2, AlertTriangle } from 'lucide-react';
import { api, getToken } from '../services/api';
import { GOOGLE_MAPS_SCRIPT_ID, GOOGLE_MAPS_LIBRARIES } from '../lib/googleMaps';

// Keys match the backend's exact category whitelist (gadidosti-backend's
// src/constants/mechanicCategories.js) — free text is never sent.
const CATEGORIES = [
  { key: 'truck_repair', label: 'Truck Repair' },
  { key: 'heavy_vehicle_repair', label: 'Heavy Vehicle' },
  { key: 'diesel_engine_repair', label: 'Diesel Engine' },
  { key: 'truck_tyre_repair', label: 'Tyre Repair' },
  { key: 'roadside_assistance', label: 'Roadside Assistance' },
];
const RADIUS_OPTIONS = [10, 25, 50, 100];

function MechanicCard({ mechanic }) {
  const { name, address, distanceKm, rating, reviewCount, openNow, businessStatus, openingHours, phone, internationalPhone, phoneAvailable, mapsUrl, directionsUrl, latitude, longitude } = mechanic;
  const directions = directionsUrl || mapsUrl || `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
  const callNumber = internationalPhone || phone;

  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-poppins font-semibold text-secondary text-sm truncate">{name}</p>
          {address && <p className="text-xs text-neutral-500 mt-0.5 flex items-start gap-1"><MapPin size={11} className="flex-shrink-0 mt-0.5" />{address}</p>}
        </div>
        <span className="flex-shrink-0 text-xs font-bold text-primary bg-primary/10 px-2 py-1 rounded-full whitespace-nowrap">{distanceKm} km</span>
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

      {openingHours?.length > 0 && (
        <p className="text-[11px] text-neutral-400 mt-1.5 flex items-start gap-1"><Clock size={11} className="flex-shrink-0 mt-0.5" />{openingHours[0]}</p>
      )}

      <div className="flex items-center gap-2 mt-3 pt-3 border-t border-neutral-100">
        {phoneAvailable ? (
          <a href={`tel:${callNumber}`} className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-primary text-white text-xs font-bold hover:bg-primary/90 transition-colors">
            <Phone size={13} /> Call
          </a>
        ) : (
          <span className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-neutral-100 text-neutral-400 text-xs font-semibold">No phone listed</span>
        )}
        <a href={directions} target="_blank" rel="noreferrer" className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border border-neutral-200 text-neutral-700 text-xs font-bold hover:border-primary hover:text-primary transition-colors">
          <Navigation2 size={13} /> Directions
        </a>
      </div>
    </div>
  );
}

export default function Mechanics() {
  const { isLoaded } = useJsApiLoader({ id: GOOGLE_MAPS_SCRIPT_ID, googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY, libraries: GOOGLE_MAPS_LIBRARIES });
  const autocompleteRef = useRef(null);

  const [address, setAddress] = useState('');
  const [coords, setCoords] = useState(null);
  const [category, setCategory] = useState('truck_repair');
  const [radiusKm, setRadiusKm] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const onPlaceChanged = () => {
    const place = autocompleteRef.current?.getPlace();
    const location = place?.geometry?.location;
    if (!location) return;
    setCoords({ lat: location.lat(), lng: location.lng() });
    setAddress(place.formatted_address || place.name || '');
  };

  const search = async (overrideCategory = category, overrideRadius = radiusKm) => {
    if (!coords) {
      setError('Pick an address from the suggestions first.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({
        latitude: String(coords.lat),
        longitude: String(coords.lng),
        radius_km: String(overrideRadius),
        category: overrideCategory,
      });
      const response = await api.get(`/api/mechanics/nearby?${query.toString()}`, getToken());
      if (response.success) {
        setResult(response.data);
      } else {
        setError(response.message || 'Could not search for mechanics right now.');
      }
    } catch {
      setError('Network error — could not search for mechanics.');
    } finally {
      setLoading(false);
    }
  };

  const handleCategoryChange = (key) => {
    setCategory(key);
    if (coords) search(key, radiusKm);
  };
  const handleRadiusChange = (km) => {
    setRadiusKm(km);
    if (coords) search(category, km);
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h1 className="text-2xl font-poppins font-bold text-secondary">Mechanics</h1>
        <p className="text-sm text-neutral-500 mt-1">Find repair workshops near any address — same live Google Places search the driver app uses</p>
      </div>

      <div className="card p-5">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center flex-shrink-0">
            <Wrench size={18} className="text-amber-600" />
          </div>
          <p className="text-sm font-semibold text-secondary">Search by address</p>
        </div>

        {isLoaded ? (
          <Autocomplete onLoad={(a) => { autocompleteRef.current = a; }} onPlaceChanged={onPlaceChanged}>
            <input
              type="text"
              value={address}
              onChange={(e) => { setAddress(e.target.value); setCoords(null); }}
              placeholder="Type an address and pick a suggestion..."
              className="form-input"
            />
          </Autocomplete>
        ) : (
          <input disabled placeholder="Loading Google Maps..." className="form-input opacity-50" />
        )}

        <div className="mt-4 flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              onClick={() => handleCategoryChange(c.key)}
              disabled={loading}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors disabled:opacity-50 ${
                category === c.key ? 'bg-primary text-white border-primary' : 'bg-white text-neutral-600 border-neutral-200 hover:border-primary hover:text-primary'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="mt-2.5 flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wide mr-1">Radius</span>
          {RADIUS_OPTIONS.map((km) => (
            <button
              key={km}
              onClick={() => handleRadiusChange(km)}
              disabled={loading}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors disabled:opacity-50 ${
                radiusKm === km ? 'bg-secondary text-white border-secondary' : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-400'
              }`}
            >
              {km} km
            </button>
          ))}
        </div>

        <button
          onClick={() => search()}
          disabled={loading || !coords}
          className="mt-4 w-full sm:w-auto px-5 py-2.5 rounded-lg bg-primary text-white text-sm font-bold hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5"
        >
          <Search size={15} /> Search
        </button>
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
            <p className="text-xs text-neutral-500">{result.count} {result.count === 1 ? 'result' : 'results'} within {result.radiusKm} km</p>
            <p className="text-[10px] font-semibold text-neutral-400">via Google Maps</p>
          </div>
          {result.disclaimer && <p className="text-[11px] text-neutral-400 px-1 -mt-2">{result.disclaimer}</p>}

          {result.mechanics.length === 0 ? (
            <div className="card p-10 text-center text-neutral-400">
              No mechanics found within {result.radiusKm} km. Try a wider radius or a different category.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {result.mechanics.map((m) => <MechanicCard key={m.placeId} mechanic={m} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
