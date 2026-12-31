import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTimeSlots, useCreateReservation, type PortalReservationInput } from '../../hooks/useBooking';
import { formatLocalDate } from '../../utils/timeFormatting';
import { localizeCancellationPolicy } from '../../utils/cancellationPolicy';
import DepositPaymentStep from './DepositPaymentStep';
import GuestDetailsForm from './GuestDetailsForm';

export interface RestaurantInfo {
  id: string;
  name: string;
  type: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  website: string;
  slug: string;
  business_hours: Record<string, { open_time?: string; close_time?: string; is_open?: boolean; open?: string; close?: string; closed?: boolean }>;
  max_party_size: number;
  min_party_size: number;
  advance_booking_days: number;
  average_dining_duration: number;
  cancellation_policy?: string | null;
  deposit_config?: {
    enabled: boolean;
    type?: 'flat' | 'per_person';
    amount?: number;
  };
  /** True when the restaurant has WhatsApp notifications enabled. Used by
   *  the confirmation page to decide whether to promise a reminder (BUG #25). */
  whatsapp_enabled?: boolean;
  /** Owner-uploaded cover photo (public URL in the restaurant-photos bucket).
   *  null/absent → BookingPage renders the gradient + cuisine-emoji card. */
  cover_image_url?: string | null;
}

export interface TimeSlot {
  time: string;
  available: boolean;
  available_seats: number;
}

interface DepositQuote {
  id: string;
  clientSecret: string;
  amount: number;
  currency: string;
  expiresAt?: string;
  booking: PortalReservationInput;
  authorized: boolean;
}

interface BookingFormProps {
  restaurant: RestaurantInfo;
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-2 text-[13px]">
      <span className="text-warm-stone">{label}</span>
      <span className="font-medium text-deep-charcoal">{value}</span>
    </div>
  );
}

export default function BookingForm({ restaurant }: BookingFormProps) {
  const { t, i18n } = useTranslation();
  const dateLocale = i18n.language === 'pt-BR' ? 'pt-BR' : i18n.language === 'es' ? 'es-ES' : 'en-US';
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();

  // ─── UI state ───────────────────────────────────────────────────────────────
  const [partySize, setPartySize] = useState(2);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  // Meal-period filter for the time slot grid. Audit found a 4-col grid of
  // 15+ slots was overwhelming on first glance — most diners want either
  // lunch or dinner, not both, but the grid forced them to scan the whole
  // list. Default to "all" so we don't change behaviour for restaurants
  // that only run dinner (in which case the lunch tab won't appear at all).
  const [mealPeriodFilter, setMealPeriodFilter] = useState<'all' | 'lunch' | 'dinner'>('all');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [depositQuote, setDepositQuote] = useState<DepositQuote | null>(null);
  const [preparingDeposit, setPreparingDeposit] = useState(false);
  const [serverRequiresDeposit, setServerRequiresDeposit] = useState<boolean | null>(null);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [showPartySizeInput, setShowPartySizeInput] = useState(false);
  const [customPartySizeValue, setCustomPartySizeValue] = useState('8');
  const [timeResetHint, setTimeResetHint] = useState(false);
  const [phoneError, setPhoneError] = useState('');

  // Reset time only when the date changes (slots change entirely). For party
  // size changes we used to also clear — but in practice the slot list is
  // typically identical or a strict subset, so the previously-picked time
  // is usually still valid. Clearing silently was confusing (audit BUG #24:
  // user picks 8pm → clicks party size 4 → Confirm goes disabled with no
  // visible reason because the amber hint was below the click point).
  // Now we keep the selection and let the slot-validation effect below clear
  // it ONLY if the new available list no longer contains it.
  useEffect(() => {
    setSelectedTime(prev => {
      if (prev) setTimeResetHint(true);
      return '';
    });
  }, [selectedDate]);

  // Auto-select the first available open date so the slot grid renders immediately.
  // (Prior behaviour: blank slot area until user clicked a date — looked broken.)

  // Auto-dismiss the hint after 4 seconds
  useEffect(() => {
    if (!timeResetHint) return;
    const timer = setTimeout(() => setTimeResetHint(false), 4000);
    return () => clearTimeout(timer);
  }, [timeResetHint]);

  // Clear hint when user selects a new time
  useEffect(() => {
    if (selectedTime) setTimeResetHint(false);
  }, [selectedTime]);

  // ─── Server state ────────────────────────────────────────────────────────────
  const { data: rawTimeSlots = [], isLoading: loadingSlots } = useTimeSlots(
    restaurant.id, selectedDate, partySize
  );
  const reserve = useCreateReservation();

  // If the slot list reloads (e.g. after party-size change) and the previously
  // picked time is no longer available, clear it and show the reset hint.
  // (BUG #24 — keep user's selection across party-size changes when possible.
  // This effect MUST be declared AFTER the useTimeSlots() call above — placing
  // it before triggered a TDZ "Cannot access rawTimeSlots before initialization"
  // that errored the entire BookingPage in prod.)
  useEffect(() => {
    if (!selectedTime) return;
    if (rawTimeSlots.length === 0) return; // still loading
    const stillAvailable = rawTimeSlots.some(s => s.time === selectedTime && s.available);
    if (!stillAvailable) {
      setSelectedTime('');
      setTimeResetHint(true);
    }
  }, [rawTimeSlots, selectedTime]);

  // Auto-select first available open date once the date list is computed.
  // Without this the slot grid stays blank on first load — looked broken to testers.
  // We compute availableDates below; this effect runs after each render that produces a list.

  // Filter out past time slots when the selected date is today
  const timeSlots = useMemo(() => {
    const todayStr = formatLocalDate(new Date());
    if (selectedDate !== todayStr) return rawTimeSlots;
    const now = new Date();
    const bufferMs = 30 * 60 * 1000; // 30-minute buffer
    return rawTimeSlots.filter(slot => {
      const [h, m] = slot.time.split(':').map(Number);
      const slotDate = new Date();
      slotDate.setHours(h, m, 0, 0);
      return slotDate.getTime() > now.getTime() + bufferMs;
    });
  }, [rawTimeSlots, selectedDate]);

  // Derive which meal periods the day actually has slots for so we only
  // render the tab strip when both lunch AND dinner are available — single-
  // period restaurants (e.g. dinner only) shouldn't see a useless "Almoço"
  // tab that returns nothing.
  // Cutoff at 17:00 — matches how Brazilian restaurants split lunch/dinner
  // service. Adjust here if a future restaurant config field overrides it.
  const LUNCH_DINNER_CUTOFF_HOUR = 17;
  const hasLunchSlots = useMemo(
    () => timeSlots.some(s => Number(s.time.split(':')[0]) < LUNCH_DINNER_CUTOFF_HOUR),
    [timeSlots],
  );
  const hasDinnerSlots = useMemo(
    () => timeSlots.some(s => Number(s.time.split(':')[0]) >= LUNCH_DINNER_CUTOFF_HOUR),
    [timeSlots],
  );
  const showMealPeriodTabs = hasLunchSlots && hasDinnerSlots;

  const visibleTimeSlots = useMemo(() => {
    if (!showMealPeriodTabs || mealPeriodFilter === 'all') return timeSlots;
    return timeSlots.filter(slot => {
      const hour = Number(slot.time.split(':')[0]);
      return mealPeriodFilter === 'lunch'
        ? hour < LUNCH_DINNER_CUTOFF_HOUR
        : hour >= LUNCH_DINNER_CUTOFF_HOUR;
    });
  }, [timeSlots, mealPeriodFilter, showMealPeriodTabs]);

  // ─── Derived ─────────────────────────────────────────────────────────────────
  const availableDates = useMemo(() => {
    const days: { value: string; label: string; dayKey: string; dayNum: number; monthShort: string; weekdayShort: string; isToday: boolean; isFirstOfMonth: boolean }[] = [];
    const limit = restaurant.advance_booking_days || 30;
    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const todayStr = formatLocalDate(new Date());
    let prevMonth = -1;

    for (let i = 0; i < limit; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const value = formatLocalDate(d);
      const dayKey = dayNames[d.getDay()];
      const dayHours = restaurant.business_hours[dayKey];
      if (!dayHours || dayHours.is_open === false || dayHours.closed) continue;
      const label = d.toLocaleDateString(dateLocale, { weekday: 'short', month: 'short', day: 'numeric' });
      const monthShort = d.toLocaleDateString(dateLocale, { month: 'short' });
      const weekdayShort = d.toLocaleDateString(dateLocale, { weekday: 'short' });
      const isFirstOfMonth = d.getMonth() !== prevMonth;
      prevMonth = d.getMonth();
      days.push({ value, label, dayKey, dayNum: d.getDate(), monthShort, weekdayShort, isToday: value === todayStr, isFirstOfMonth });
    }
    return days;
  }, [restaurant, dateLocale]);

  // Default to the first available open date once the list is ready.
  useEffect(() => {
    if (selectedDate || availableDates.length === 0) return;
    setSelectedDate(availableDates[0].value);
  }, [availableDates, selectedDate]);

  // M1: paginate the date strip — earlier behaviour showed only the first 21
  // days with no way to scroll forward. Now we show 14 days at a time with
  // < / > buttons so the customer can book up to advance_booking_days out.
  const DATE_PAGE_SIZE = 14;
  const [datePageStart, setDatePageStart] = useState(0);
  const visibleDates = useMemo(
    () => availableDates.slice(datePageStart, datePageStart + DATE_PAGE_SIZE),
    [availableDates, datePageStart]
  );
  const canPageBack = datePageStart > 0;
  const canPageForward = datePageStart + DATE_PAGE_SIZE < availableDates.length;
  const currentMonthLabel = useMemo(() => {
    if (visibleDates.length === 0) return '';
    const first = visibleDates[0];
    const last = visibleDates[visibleDates.length - 1];
    if (first.monthShort === last.monthShort) return first.monthShort;
    return `${first.monthShort} – ${last.monthShort}`;
  }, [visibleDates]);

  const formatTime = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    // PT-BR and ES use 24-hour format; EN uses 12-hour AM/PM
    if (i18n.language === 'pt-BR' || i18n.language.startsWith('es')) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    const period = h >= 12 ? 'PM' : 'AM';
    const hour = h > 12 ? h - 12 : h === 0 ? 12 : h;
    return `${hour}:${String(m).padStart(2, '0')} ${period}`;
  };

  const depositRequired = serverRequiresDeposit ?? (restaurant.deposit_config?.enabled === true);
  const depositStep = depositQuote && !depositQuote.authorized;

  const submitBooking = (booking: PortalReservationInput) => {
    reserve.mutate(booking, {
      onSuccess: ({ reservation }) => {
        navigate(`/book/${slug}/confirmed?id=${encodeURIComponent(reservation.id)}&rid=${encodeURIComponent(restaurant.id)}`, {
          state: { reservation, receiptId: reservation.id, customerPhone: booking.customer_phone, restaurant_name: restaurant.name, restaurant_id: restaurant.id },
        });
      },
      onError: ({ code }) => {
        if (code === 'deposit_required') setServerRequiresDeposit(true);
        if (code && ['deposit_invalid', 'deposit_quote_changed', 'deposit_closed', 'deposit_consumed'].includes(code)) {
          setDepositQuote(null);
        }
      },
    });
  };

  const handleSubmit = async () => {
    if (depositQuote?.authorized) {
      submitBooking({ ...depositQuote.booking, deposit_quote_id: depositQuote.id });
      return;
    }
    const booking = {
      restaurant_id: restaurant.id,
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      customer_email: customerEmail.trim() || undefined,
      party_size: partySize,
      date: selectedDate,
      time: selectedTime,
      special_requests: specialRequests.trim() || undefined,
    };
    if (!depositRequired) {
      submitBooking(booking);
      return;
    }

    reserve.reset();
    setDepositError(null);
    setPreparingDeposit(true);
    try {
      const tokenRes = await fetch('/api/booking-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restaurant_id: restaurant.id }),
      });
      const tokenData = await tokenRes.json();
      if (tokenData.code === 'deposit_not_required') {
        setServerRequiresDeposit(false);
        return;
      }
      if (!tokenRes.ok || !tokenData.token) throw new Error('Failed to authorize payment setup');

      const quoteRes = await fetch('/api/create-deposit-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...booking, booking_token: tokenData.token }),
      });
      const data = await quoteRes.json();
      if (!quoteRes.ok || !data.quote_id) {
        if (data.code === 'deposit_not_required') setServerRequiresDeposit(false);
        setDepositError(data.error || t('booking.depositError', 'Payment setup failed. Please try again.'));
        return;
      }
      setDepositQuote({
        id: data.quote_id,
        clientSecret: data.client_secret,
        amount: data.deposit_amount,
        currency: data.currency,
        expiresAt: data.expires_at,
        booking,
        authorized: false,
      });
    } catch {
      setDepositError(t('booking.depositError', 'Payment setup failed. Please try again.'));
    } finally {
      setPreparingDeposit(false);
    }
  };

  const handleDepositSuccess = () => {
    if (!depositQuote) return;
    setDepositQuote({ ...depositQuote, authorized: true });
    submitBooking({ ...depositQuote.booking, deposit_quote_id: depositQuote.id });
  };

  const leaveDeposit = () => {
    if (!depositQuote) return;
    const { booking, id } = depositQuote;
    setDepositQuote(null);
    void fetch('/api/create-deposit-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...booking, action: 'abandon', deposit_quote_id: id }),
      keepalive: true,
    }).catch(() => {
      // The expiry job retries cleanup if the request did not reach the server.
    });
  };

  /** Phone is valid if it contains at least 10 digits (ignoring formatting chars). */
  const isPhoneValid = (phone: string) => phone.replace(/\D/g, '').length >= 10;

  const canSubmit = customerName.trim() !== '' && customerPhone.trim() !== '' && isPhoneValid(customerPhone) && selectedDate && selectedTime;

  // Explain WHY confirm is disabled — audit BUG #24 showed a paying customer
  // staring at a grey button with no signal that they were missing a time
  // (silently cleared when they bumped party size).
  let disabledReason = '';
  if (!selectedDate) disabledReason = t('booking.missingDate', 'Pick a date to continue');
  else if (!selectedTime) disabledReason = t('booking.missingTime', 'Pick a time to continue');
  else if (!customerName.trim()) disabledReason = t('booking.missingName', 'Add your name to continue');
  else if (!customerPhone.trim() || !isPhoneValid(customerPhone)) disabledReason = t('booking.missingPhone', 'Add a valid phone number to continue');

  return (
    <div className="flex-1 max-w-[540px]">
      {/* Header */}
      <div className="mb-9">
        <h1 className="font-serif text-4xl text-deep-charcoal tracking-tight mb-2">
          {t('booking.reserveTable')}
        </h1>
        <p className="text-[15px] text-warm-stone font-light">
          {t('booking.chooseDetails')}
        </p>
      </div>

      <fieldset disabled={preparingDeposit || reserve.isPending || Boolean(depositQuote)} className="min-w-0">
      {/* Date Selection — paginated with month nav (M1) */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-3">
          <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone">
            {t('booking.selectDate')} <span className="ml-1.5 text-deep-charcoal normal-case">{currentMonthLabel}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDatePageStart(Math.max(0, datePageStart - DATE_PAGE_SIZE))}
              disabled={!canPageBack}
              aria-label={t('booking.previousDates', 'Previous dates')}
              className="w-10 h-10 flex items-center justify-center rounded-lg border border-glass-border-dark text-stone-gray hover:text-deep-charcoal hover:border-muted-stone disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setDatePageStart(Math.min(availableDates.length - DATE_PAGE_SIZE, datePageStart + DATE_PAGE_SIZE))}
              disabled={!canPageForward}
              aria-label={t('booking.nextDates', 'Next dates')}
              className="w-10 h-10 flex items-center justify-center rounded-lg border border-glass-border-dark text-stone-gray hover:text-deep-charcoal hover:border-muted-stone disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>
        </div>
        {/* No celular, uma fileira que rola de lado (14 quadrados em 4
            fileiras gastavam a primeira tela inteira); a partir de sm, a grade. */}
        <div className="-mx-4 flex snap-x gap-1.5 overflow-x-auto scroll-px-4 px-4 pr-10 pb-1 [mask-image:linear-gradient(to_right,black_82%,transparent)] sm:[mask-image:none] sm:pr-0 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-7 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden">
          {visibleDates.map((d) => (
            <button
              type="button"
              key={d.value}
              onClick={() => setSelectedDate(d.value)}
              title={d.label}
              className={`h-[58px] w-[52px] shrink-0 snap-start sm:h-auto sm:w-auto sm:aspect-square flex flex-col items-center justify-center rounded-[10px] border text-[13px] transition-colors ${
                selectedDate === d.value
                  ? 'border-deep-charcoal bg-deep-charcoal text-white font-semibold'
                  : d.isToday
                    ? 'border-glass-border-input bg-white text-deep-charcoal font-semibold hover:border-muted-stone'
                    : 'border-glass-border-input bg-white text-stone-gray hover:border-muted-stone'
              }`}
            >
              <span className={`text-[10px] leading-tight ${selectedDate === d.value ? 'text-white/70' : 'text-muted-stone'}`}>
                {d.weekdayShort}
              </span>
              <span>{d.dayNum}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Time Selection */}
      {!selectedDate && (
        <div className="mb-8">
          <p className="text-sm text-warm-stone">
            {t('booking.selectDateToSeeSlots', 'Select a date and party size to see available time slots.')}
          </p>
        </div>
      )}
      {selectedDate && (
        <div className="mb-8">
          <div className="mb-3 flex flex-col items-start gap-2 min-[420px]:flex-row min-[420px]:items-baseline min-[420px]:justify-between min-[420px]:gap-3">
            <div className="whitespace-nowrap text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone">
              {t('booking.selectTime')}
            </div>
            {/* Meal-period tabs only render when the day actually has both
                lunch AND dinner slots — restaurants that only serve dinner
                shouldn't see an empty "Almoço" tab. */}
            {!loadingSlots && showMealPeriodTabs && (
              <div
                role="tablist"
                aria-label={t('booking.mealPeriodLabel', 'Filtrar por período')}
                className="inline-flex items-center gap-1 rounded-[46px] bg-glass-subtle backdrop-blur-glass-chip p-1"
              >
                {(['all', 'lunch', 'dinner'] as const).map((key) => (
                  <button
                    key={key}
                    role="tab"
                    type="button"
                    aria-selected={mealPeriodFilter === key}
                    onClick={() => setMealPeriodFilter(key)}
                    className={`inline-flex items-center px-3.5 py-1 min-h-[40px] sm:min-h-0 text-[11px] font-semibold rounded-full transition-colors ${
                      mealPeriodFilter === key
                        ? 'bg-white/80 text-deep-charcoal shadow-sm'
                        : 'text-stone-gray hover:text-deep-charcoal'
                    }`}
                  >
                    {key === 'all'
                      ? t('booking.mealPeriodAll', 'Todos')
                      : key === 'lunch'
                        ? t('booking.mealPeriodLunch', 'Almoço')
                        : t('booking.mealPeriodDinner', 'Jantar')}
                  </button>
                ))}
              </div>
            )}
          </div>
          {loadingSlots ? (
            <div role="status" className="flex items-center justify-center py-8 gap-3">
              <div aria-hidden="true" className="animate-spin rounded-full h-6 w-6 border-2 border-glass-border-dark border-t-burgundy" />
              <span className="text-sm text-stone-gray">{t('booking.checkingAvailability')}</span>
            </div>
          ) : visibleTimeSlots.length === 0 ? (
            <p className="text-sm text-warm-stone py-4">{t('booking.noAvailableTimes')}</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {visibleTimeSlots.map(slot => (
                <button
                  type="button"
                  key={slot.time}
                  onClick={() => slot.available && setSelectedTime(slot.time)}
                  disabled={!slot.available}
                  className={`py-3 rounded-[10px] text-sm font-medium border transition-colors ${
                    selectedTime === slot.time
                      ? 'border-deep-charcoal bg-deep-charcoal text-white font-semibold'
                      : slot.available
                        ? 'border-glass-border-input bg-white text-stone-gray hover:border-muted-stone'
                        : 'border-glass-border-dark bg-transparent text-muted-stone/50 cursor-not-allowed'
                  }`}
                >
                  {formatTime(slot.time)}
                </button>
              ))}
            </div>
          )}
          {timeResetHint && (
            <p className="text-xs text-amber-700 mt-2">
              {t('booking.timeResetHint')}
            </p>
          )}
        </div>
      )}

      {/* Party Size */}
      <div className="mb-8">
        <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone mb-3">
          {t('booking.partySize')}
        </div>
        <div className="grid grid-cols-[repeat(4,3rem)] gap-2 sm:flex sm:flex-wrap">
          {Array.from({ length: Math.min(restaurant.max_party_size, 7) }, (_, i) => i + 1).map(n => (
            <button
              type="button"
              key={n}
              onClick={() => setPartySize(n)}
              className={`w-12 h-12 rounded-xl border text-[15px] font-medium transition-colors ${
                partySize === n
                  ? 'border-deep-charcoal bg-deep-charcoal text-white font-semibold'
                  : 'border-glass-border-input bg-white/60 backdrop-blur-glass-chip text-stone-gray hover:border-muted-stone'
              }`}
            >
              {n}
            </button>
          ))}
          {restaurant.max_party_size > 7 && !showPartySizeInput && (
            <button
              type="button"
              onClick={() => setShowPartySizeInput(true)}
              className={`w-12 h-12 rounded-xl border text-[15px] font-medium transition-colors ${
                partySize > 7
                  ? 'border-deep-charcoal bg-deep-charcoal text-white font-semibold'
                  : 'border-glass-border-input bg-white/60 backdrop-blur-glass-chip text-stone-gray hover:border-muted-stone'
              }`}
            >
              {partySize > 7 ? partySize : '8+'}
            </button>
          )}
          {showPartySizeInput && (
            <div className="col-span-full flex items-center gap-2">
              <input
                type="number"
                min={8}
                max={restaurant.max_party_size}
                value={customPartySizeValue}
                onChange={e => setCustomPartySizeValue(e.target.value)}
                className="w-20 h-12 rounded-xl border border-deep-charcoal bg-white text-deep-charcoal text-center text-[15px] font-semibold focus:outline-none focus:ring-2 focus:ring-deep-charcoal/20"
                autoFocus
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    const n = parseInt(customPartySizeValue, 10);
                    if (n > 0 && n <= restaurant.max_party_size) {
                      setPartySize(n);
                      setShowPartySizeInput(false);
                    }
                  } else if (e.key === 'Escape') {
                    setShowPartySizeInput(false);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => {
                  const n = parseInt(customPartySizeValue, 10);
                  if (n > 0 && n <= restaurant.max_party_size) {
                    setPartySize(n);
                    setShowPartySizeInput(false);
                  }
                }}
                className="h-12 px-3 rounded-[100px] bg-burgundy text-white text-sm font-semibold hover:bg-burgundy-dark transition-colors"
              >
                {t('common.ok', 'OK')}
              </button>
              <button
                type="button"
                onClick={() => setShowPartySizeInput(false)}
                className="h-12 px-3 rounded-[100px] border border-glass-border-dark text-stone-gray text-sm font-medium hover:bg-glass-subtle transition-colors"
              >
                {t('common.cancel', 'Cancel')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Guest Info */}
      <GuestDetailsForm
        customerName={customerName}
        customerPhone={customerPhone}
        customerEmail={customerEmail}
        specialRequests={specialRequests}
        phoneError={phoneError}
        onNameChange={setCustomerName}
        onPhoneChange={(v) => { setCustomerPhone(v); if (phoneError) setPhoneError(''); }}
        onPhoneBlur={() => {
          if (customerPhone.trim() && !isPhoneValid(customerPhone)) {
            setPhoneError(t('booking.phoneInvalid'));
          }
        }}
        onEmailChange={setCustomerEmail}
        onSpecialRequestsChange={setSpecialRequests}
      />

      </fieldset>

      {/* Summary Card */}
      {selectedDate && selectedTime && (
        <div className="glass-card p-6 mb-6">
          <h3 className="text-sm text-deep-charcoal mb-4">{t('booking.reservationSummary')}</h3>
          <SummaryRow label={t('booking.restaurant')} value={restaurant.name} />
          <SummaryRow
            label={t('reservations.date')}
            value={new Date(selectedDate + 'T12:00:00').toLocaleDateString(dateLocale, {
              weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
            })}
          />
          <SummaryRow label={t('reservations.time')} value={formatTime(selectedTime)} />
          <SummaryRow label={t('booking.partySize')} value={`${partySize} ${t('booking.guests', { count: partySize })}`} />
          {restaurant.average_dining_duration && (
            <>
              <hr className="border-0 border-t border-dashed border-glass-border-dark my-3" />
              <SummaryRow
                label={t('booking.estimatedDuration')}
                value={`~${Math.floor(restaurant.average_dining_duration / 60)}h ${restaurant.average_dining_duration % 60}min`}
              />
            </>
          )}
        </div>
      )}

      {/* Deposit Payment Step */}
      {depositStep && (
        <div className="mb-6">
          <DepositPaymentStep
            clientSecret={depositQuote.clientSecret}
            depositAmount={depositQuote.amount}
            currency={depositQuote.currency}
            expiresAt={depositQuote.expiresAt}
            onSuccess={handleDepositSuccess}
            onCancel={leaveDeposit}
          />
        </div>
      )}

      {/* Deposit Setup Error */}
      {depositError && (
        <div className="bg-red-600/10 border border-red-600/20 rounded-xl p-3 mb-4">
          <p className="text-sm text-red-600">{depositError}</p>
        </div>
      )}

      {/* Submit Error */}
      {reserve.isError && (
        <div className="bg-red-600/10 border border-red-600/20 rounded-xl p-3 mb-4">
          <p className="text-sm text-red-600">{reserve.error.message}</p>
        </div>
      )}

      {/* Disabled-reason hint — only shown when the button is disabled and
          we have something specific to say. Keeps users moving instead of
          staring at a grey button. */}

      {/* Submit Button */}
      {!depositStep && (
        <button
          type="button"
          onClick={handleSubmit}
          disabled={(!canSubmit && !depositQuote?.authorized) || reserve.isPending || preparingDeposit}
          className="w-full py-4 rounded-[100px] text-[15px] font-semibold bg-burgundy hover:bg-burgundy-dark disabled:bg-border-gray disabled:text-muted-stone text-white transition-colors flex items-center justify-center gap-2"
        >
          {reserve.isPending || preparingDeposit ? (
            <>
              <div aria-hidden="true" className="animate-spin rounded-full h-4 w-4 border-2 border-white/30 border-t-white" />
              {t('booking.confirming')}
            </>
          ) : depositRequired && !depositQuote?.authorized ? (
            t('booking.continueToPayment')
          ) : (
            t('booking.confirmReservation')
          )}
        </button>
      )}
      {/* O que falta, como texto de apoio logo abaixo do botão: não é um erro
          (ninguém errou nada ainda), então não usa a caixa âmbar de aviso. */}
      {!depositStep && !canSubmit && disabledReason && (
        <p className="mt-2.5 text-center text-[12.5px] text-muted-stone" aria-live="polite">
          {disabledReason}
        </p>
      )}
      {/* M2: cancellation policy moved out of the buried "tiny gray text"
          state into a proper info card. Same content, but the surrounding
          card + icon makes it actually readable instead of a footnote. */}
      <div className="mt-5 pt-4 border-t hairline flex items-start gap-2.5">
        <svg className="w-4 h-4 text-muted-stone flex-shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 2L2 7v10l10 5 10-5V7l-10-5z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
        <p className="text-[12.5px] text-stone-gray leading-relaxed">
          {/* Use the locale-aware resolver — previously this rendered the
              language-frozen literal from the DB, so a customer browsing in
              pt-BR at a restaurant onboarded in English saw English. */}
          {localizeCancellationPolicy(restaurant.cancellation_policy, t)}
        </p>
      </div>
    </div>
  );
}
