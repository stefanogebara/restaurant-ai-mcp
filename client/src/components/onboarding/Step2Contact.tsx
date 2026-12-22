/**
 * Step 2: Contact & Business Hours - Modern Elegant Design
 *
 * Collects contact information and operating hours:
 * - Phone number
 * - Email
 * - Website (optional)
 * - Service type selection (breakfast, lunch, dinner)
 * - Business hours with multi-period support
 * - Average dining duration
 */

import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { OnboardingStepProps } from '../../types/onboarding.types';
import PhoneInput, { validateFullPhoneNumber, type CountryCode } from '../common/PhoneInput';
import ThiingsIcon, { type IconName } from '../common/ThiingsIcon';
import CnpjConfirmPanel from './CnpjConfirmPanel';
import { trackMenuUrlProvided } from '../../lib/analytics';

// Service type presets with recommended hours
// Labels/descriptions are i18n keys resolved at render time
const SERVICE_PRESETS = {
  breakfast_lunch: {
    labelKey: 'onboarding.serviceBreakfastLunch',
    icon: 'coffee' as IconName,
    descKey: 'onboarding.serviceBreakfastLunchDesc',
    defaultHours: { open: '07:00', close: '15:00' },
    periods: [{ open: '07:00', close: '15:00' }]
  },
  lunch_only: {
    labelKey: 'onboarding.serviceLunchOnly',
    icon: 'sun' as IconName,
    descKey: 'onboarding.serviceLunchOnlyDesc',
    defaultHours: { open: '11:30', close: '15:30' },
    periods: [{ open: '11:30', close: '15:30' }]
  },
  lunch_dinner: {
    labelKey: 'onboarding.serviceLunchDinner',
    icon: 'utensils' as IconName,
    descKey: 'onboarding.serviceLunchDinnerDesc',
    defaultHours: { open: '12:00', close: '23:00' },
    periods: [
      { open: '12:00', close: '15:30' },
      { open: '19:00', close: '23:00' }
    ]
  },
  dinner_only: {
    labelKey: 'onboarding.serviceDinnerOnly',
    icon: 'moon' as IconName,
    descKey: 'onboarding.serviceDinnerOnlyDesc',
    defaultHours: { open: '18:00', close: '23:00' },
    periods: [{ open: '18:00', close: '23:00' }]
  },
  all_day: {
    labelKey: 'onboarding.serviceAllDay',
    icon: 'clock' as IconName,
    descKey: 'onboarding.serviceAllDayDesc',
    defaultHours: { open: '08:00', close: '23:00' },
    periods: [{ open: '08:00', close: '23:00' }]
  },
  custom: {
    labelKey: 'onboarding.serviceCustom',
    icon: 'gear' as IconName,
    descKey: 'onboarding.serviceCustomDesc',
    defaultHours: { open: '12:00', close: '22:00' },
    periods: [{ open: '12:00', close: '22:00' }]
  }
};

type ServiceType = keyof typeof SERVICE_PRESETS;

// Nenhum preset "selecionado" por default: o tile marcado mentia sobre o
// estado (os horários podiam ter vindo do Google) e um clique no tile já
// "selecionado" sobrescrevia os 7 dias com o horário genérico do preset
// (auditoria 24/ago). Sem seleção fantasma, um clique é sempre intencional.

const DAY_KEYS: Record<string, string> = {
  Monday: 'onboarding.dayMonday',
  Tuesday: 'onboarding.dayTuesday',
  Wednesday: 'onboarding.dayWednesday',
  Thursday: 'onboarding.dayThursday',
  Friday: 'onboarding.dayFriday',
  Saturday: 'onboarding.daySaturday',
  Sunday: 'onboarding.daySunday',
};

// Country-localised TLD for placeholder hints. The previous
// `t('onboarding.emailPlaceholder')` resolved to `contato@restaurante.com.br`
// regardless of selected country, so an Italian/Spanish/French signup still
// saw a `.com.br` ghost — caught in 2026-05-17 E2E audit. We compute the
// placeholder from the selected country code at render time.
const COUNTRY_TLD: Record<string, string> = {
  BR: '.com.br', PT: '.pt', ES: '.es', FR: '.fr', IT: '.it', DE: '.de',
  NL: '.nl', BE: '.be', CH: '.ch', AT: '.at', GB: '.co.uk',
  US: '.com', CA: '.ca', MX: '.com.mx', AR: '.com.ar', CO: '.co',
  CL: '.cl', PE: '.pe', JP: '.jp', CN: '.cn', IN: '.in',
  AU: '.com.au', NZ: '.co.nz', KR: '.co.kr', SG: '.com.sg', AE: '.ae',
  ZA: '.co.za', NG: '.com.ng', EG: '.eg', MA: '.ma',
};
const tldFor = (countryCode: string | undefined): string =>
  COUNTRY_TLD[(countryCode || '').toUpperCase()] || '.com';

/**
 * A day's hours are valid when close is after open — OR close is exactly
 * '00:00', which the availability backend (api/portal.js) explicitly treats
 * as midnight / end-of-day. Any *other* close <= open is a real
 * misconfiguration: general overnight hours (e.g. 18:00→02:00) are not yet
 * supported downstream, so they must stay blocked here rather than silently
 * produce zero bookable slots.
 *
 * Exported for unit testing.
 */
export function isDayHoursValid(openTime: string, closeTime: string): boolean {
  if (closeTime === '00:00') return true;
  return closeTime > openTime;
}

export default function Step2Contact({ data, updateData, onNext, onBack, keepsTest }: OnboardingStepProps) {
  const { t } = useTranslation();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [hoursErrors, setHoursErrors] = useState<Record<string, string>>({});
  const [selectedServiceType, setSelectedServiceType] = useState<ServiceType | null>(null);
  // Seed from the default preset so the multi-period banner + service-periods
  // summary render correctly on first paint. (The old init effect guarded on
  // open_time === '09:00', but the orchestrator default is '12:00' — so it
  // was dead code and this flag was wrongly stuck at false.)
  const [useMultiplePeriods, setUseMultiplePeriods] = useState(false);
  // CNPJ já confirmado (ou pulado) some da tela. Começa resolvido quando o
  // dado já veio de outro caminho — reabrir a pergunta a cada volta ao passo
  // transformaria uma cortesia em obstáculo.
  const [cnpjResolvido, setCnpjResolvido] = useState(Boolean(data.cnpj));

  const handlePhoneChange = useCallback((fullNumber: string, isValid: boolean) => {
    updateData({ phone_number: fullNumber });
    if (!isValid && fullNumber.length > 4) {
      setErrors((prev) => ({ ...prev, phone_number: t('onboarding.phoneInvalid') }));
    } else {
      setErrors((prev) => ({ ...prev, phone_number: '' }));
    }
  }, [updateData, t]);

  // Apply service preset when selected
  const applyServicePreset = (serviceType: ServiceType) => {
    setSelectedServiceType(serviceType);
    const preset = SERVICE_PRESETS[serviceType];

    // Determine if this preset uses multiple periods
    const hasMultiplePeriods = preset.periods.length > 1;
    setUseMultiplePeriods(hasMultiplePeriods);

    // Update all days with the preset hours
    const updatedHours = data.business_hours.map((day) => ({
      ...day,
      open_time: preset.defaultHours.open,
      close_time: preset.defaultHours.close,
      periods: preset.periods, // Store periods for multi-service restaurants
    }));
    updateData({ business_hours: updatedHours });
  };

  const validate = () => {
    const newErrors: Record<string, string> = {};

    if (!data.phone_number.trim()) {
      newErrors.phone_number = t('onboarding.phoneRequired');
    } else if (!validateFullPhoneNumber(data.phone_number)) {
      // Shared validator with PhoneInput — catches junk like +55 00000000000
      // that the old length-only regex let through to a live launch.
      newErrors.phone_number = t('onboarding.phoneInvalidFormat', 'Please use international format starting with the country code, e.g. +55 11 98765-4321.');
    } else if (errors.phone_number) {
      newErrors.phone_number = errors.phone_number;
    }
    if (!data.email.trim()) {
      newErrors.email = t('onboarding.emailRequired');
    } else if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(data.email)) {
      newErrors.email = t('onboarding.emailInvalid');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Full sweep of every open day's hours. hoursErrors is otherwise only
  // populated incrementally by updateDayHours — a user who never touches a
  // time field could previously Continue past invalid restored/preset hours.
  const validateAllHours = (): boolean => {
    const newHoursErrors: Record<string, string> = {};
    data.business_hours.forEach((day) => {
      if (day.is_open && !isDayHoursValid(day.open_time, day.close_time)) {
        newHoursErrors[day.day] = t('onboarding.closingAfterOpening');
      }
    });
    setHoursErrors(newHoursErrors);
    return Object.keys(newHoursErrors).length === 0;
  };

  const handleContinue = () => {
    // Compute both before the &&, so phone/email AND hours errors both render
    // even when the first check fails.
    const contactOk = validate();
    const hoursOk = validateAllHours();
    if (contactOk && hoursOk && onNext) {
      // Medido no avanço do passo, não a cada tecla: o que interessa é se o
      // dono SAIU com o cardápio preenchido. `has_website` separa quem só tem
      // o PDF de quem tem site — os dois perfis exigem produtos diferentes.
      const menu = (data.menu_url || '').trim();
      if (menu) {
        trackMenuUrlProvided({
          is_pdf: /\.pdf(\?|$)/i.test(menu),
          has_website: Boolean((data.website || '').trim()),
        });
      }
      onNext();
    }
  };

  const copyHoursToAll = () => {
    const firstDay = data.business_hours[0];
    const updatedHours = data.business_hours.map((day) => ({
      ...day,
      is_open: firstDay.is_open,
      open_time: firstDay.open_time,
      close_time: firstDay.close_time,
    }));
    updateData({ business_hours: updatedHours });
  };

  const updateDayHours = (index: number, field: string, value: string | boolean) => {
    const updatedHours = [...data.business_hours];
    const updatedDay = { ...updatedHours[index], [field]: value };
    updatedHours[index] = updatedDay;
    updateData({ business_hours: updatedHours });

    if ((field === 'close_time' || field === 'open_time') && typeof value === 'string') {
      if (!isDayHoursValid(updatedDay.open_time, updatedDay.close_time)) {
        setHoursErrors(prev => ({ ...prev, [updatedDay.day]: t('onboarding.closingAfterOpening') }));
      } else {
        setHoursErrors(prev => { const next = { ...prev }; delete next[updatedDay.day]; return next; });
      }
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="space-y-6"
    >
      <div>
        <h2 className="font-serif text-3xl text-deep-charcoal mb-2">{t('onboarding.step2Heading')}</h2>
        <p className="text-stone-gray text-sm">{t('onboarding.step2Subtitle')}</p>
      </div>

      {/* Phone Number with Country Code */}
      <PhoneInput
        value={data.phone_number}
        onChange={handlePhoneChange}
        defaultCountry={(data.country_code?.toUpperCase() || 'BR') as CountryCode}
        label={t('onboarding.restaurantPhoneLabel')}
        required
        error={errors.phone_number}
      />

      {/* Email */}
      <div>
        <label htmlFor="email" className="block text-sm font-semibold text-deep-charcoal mb-2">
          {t('onboarding.businessEmailLabel')}
        </label>
        <input
          id="email"
          type="email"
          value={data.email}
          onChange={(e) => updateData({ email: e.target.value })}
          onFocus={() => setErrors((prev) => ({ ...prev, email: '' }))}
          onBlur={(e) => {
            const val = e.target.value.trim();
            if (!val) {
              setErrors((prev) => ({ ...prev, email: t('onboarding.emailRequired') }));
            } else if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(val)) {
              setErrors((prev) => ({ ...prev, email: t('onboarding.emailInvalid') }));
            }
          }}
          placeholder={`contact@restaurant${tldFor(data.country_code)}`}
          className="w-full px-4 py-3 bg-white/60 backdrop-blur-glass-chip border border-glass-border-input rounded-xl text-deep-charcoal placeholder-muted-stone focus:outline-none focus:ring-2 focus:ring-burgundy focus:border-transparent transition-all"
        />
        {errors.email && (
          <p className="mt-1 text-sm text-burgundy">{errors.email}</p>
        )}
      </div>

      {!keepsTest && (<>
      {/* Website (Optional) */}
      <div>
        <label htmlFor="website" className="block text-sm font-semibold text-deep-charcoal mb-2">
          {t('onboarding.websiteLabel')}
        </label>
        <input
          id="website"
          type="url"
          value={data.website || ''}
          onChange={(e) => updateData({ website: e.target.value })}
          placeholder={`https://yourrestaurant${tldFor(data.country_code)}`}
          className="w-full px-4 py-3 bg-white/60 backdrop-blur-glass-chip border border-glass-border-input rounded-xl text-deep-charcoal placeholder-muted-stone focus:outline-none focus:ring-2 focus:ring-burgundy focus:border-transparent transition-all"
        />
      </div>

      {/* Link do cardápio.
          A extração automática acha o cardápio na maioria dos sites, mas
          depende do site existir e publicar preços. Perguntar cobre o resto:
          o dono responde em cinco segundos e sabe onde o cardápio está melhor
          que qualquer heurística. Vale sozinho, sem site — muito restaurante
          só tem um PDF no Drive. Sem isso, a IA não responde "quanto custa a
          moqueca?", que é a pergunta mais comum no WhatsApp. */}
      <div>
        <label htmlFor="menu_url" className="block text-sm font-semibold text-deep-charcoal mb-2">
          {t('onboarding.menuUrlLabel', 'Link do cardápio (opcional)')}
        </label>
        <input
          id="menu_url"
          type="url"
          value={data.menu_url || ''}
          onChange={(e) => updateData({ menu_url: e.target.value })}
          placeholder={t('onboarding.menuUrlPlaceholder', 'https://... ou um PDF do cardápio')}
          className="w-full px-4 py-3 bg-white/60 backdrop-blur-glass-chip border border-glass-border-input rounded-xl text-deep-charcoal placeholder-muted-stone focus:outline-none focus:ring-2 focus:ring-burgundy focus:border-transparent transition-all"
        />
        <p className="mt-1.5 text-xs text-muted-stone">
          {t('onboarding.menuUrlHint', 'Com o cardápio, a IA responde perguntas de preço dos clientes. Aceita PDF.')}
        </p>
      </div>

      </>)}

      {/* Confirmação de CNPJ + sócio (item 5 do plano zero-toque).
          Fica aqui, no passo de contato, porque é onde o dono já está
          conferindo dados da empresa — e some sozinho depois de confirmado
          ou pulado, para não virar mais uma etapa obrigatória. */}
      {/* CNPJ é cadastro da Receita Federal — só faz sentido para o Brasil.
          Antes, um cadastro de Madri consultava a Receita e recebia "Não
          encontramos sua empresa" em português. */}
      {!cnpjResolvido && (data.country_code === 'BR' || /\bbrasil\b|\bbrazil\b/i.test(data.country || '')) && (
        <div className="border-t border-glass-border-input pt-5">
          <CnpjConfirmPanel
            nome={data.restaurant_name}
            cidade={data.city}
            onConfirm={(dados) => {
              updateData({
                cnpj: dados.cnpj,
                razao_social: dados.razao_social || undefined,
                socio_confirmado: dados.socio_confirmado,
              });
              setCnpjResolvido(true);
            }}
            onSkip={() => setCnpjResolvido(true)}
          />
        </div>
      )}

      {/* Service Type Selection */}
      <div>
        <label className="block text-sm font-semibold text-deep-charcoal mb-3">
          {t('onboarding.serviceTypeLabel')}
        </label>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
          {(Object.keys(SERVICE_PRESETS) as ServiceType[]).map((type) => {
            const preset = SERVICE_PRESETS[type];
            const isSelected = selectedServiceType === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => applyServicePreset(type)}
                className={`
                  p-3 rounded-2xl border-2 text-left transition-all
                  ${isSelected
                    ? 'border-burgundy bg-burgundy/5'
                    : 'border-glass-border-dark bg-white/60 backdrop-blur-glass-chip hover:bg-white/85 hover:border-burgundy/50'
                  }
                `}
              >
                <div className="flex items-center gap-2 mb-1">
                  <ThiingsIcon
                    name={preset.icon}
                    pxSize={18}
                    className={isSelected ? 'text-burgundy' : 'text-muted-stone'}
                  />
                  <span className="text-sm font-semibold text-deep-charcoal">{t(preset.labelKey)}</span>
                </div>
                <p className="text-xs text-stone-gray">{t(preset.descKey)}</p>
              </button>
            );
          })}
        </div>

        {/* Multi-period info banner */}
        {useMultiplePeriods && (
          <div className="mb-4 p-3 bg-burgundy/5 border border-burgundy/20 rounded-xl">
            <div className="flex items-start gap-2">
              <ThiingsIcon name="info" pxSize={15} className="text-burgundy flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm text-burgundy font-medium">{t('onboarding.splitServiceTitle')}</p>
                <p className="text-xs text-stone-gray mt-1">
                  {t('onboarding.splitServiceDesc')}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Business Hours */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <label className="block text-sm font-semibold text-deep-charcoal">{t('onboarding.businessHoursLabel')}</label>
          <button
            type="button"
            onClick={copyHoursToAll}
            className="text-xs text-burgundy hover:underline font-medium"
          >
            {t('onboarding.copyMondayToAll')}
          </button>
        </div>

        <div className="space-y-2 max-h-64 overflow-y-auto pr-2">
          {data.business_hours.map((day, index) => (
            <div key={day.day}>
              <div className="flex flex-wrap items-center gap-3 p-3 bg-white/40 backdrop-blur-glass-chip rounded-xl border border-glass-border-dark">
                <div className="w-20 sm:w-24">
                  <span className="text-deep-charcoal font-medium text-sm">{t(DAY_KEYS[day.day] || day.day)}</span>
                </div>
                <label className="flex items-center">
                  <input
                    type="checkbox"
                    checked={day.is_open}
                    onChange={(e) => updateDayHours(index, 'is_open', e.target.checked)}
                    className="w-4 h-4 text-burgundy bg-white/60 border-glass-border-input rounded focus:ring-2 focus:ring-burgundy"
                  />
                  <span className="ml-2 text-deep-charcoal text-sm">{t('onboarding.open')}</span>
                </label>
                {day.is_open && (
                  <>
                    <input
                      type="time"
                      value={day.open_time}
                      onChange={(e) => updateDayHours(index, 'open_time', e.target.value)}
                      className="px-3 py-1.5 bg-white/60 backdrop-blur-glass-chip border border-glass-border-input rounded-xl text-deep-charcoal text-sm focus:outline-none focus:ring-2 focus:ring-burgundy"
                    />
                    <span className="text-stone-gray text-sm">{t('onboarding.to')}</span>
                    <input
                      type="time"
                      value={day.close_time}
                      onChange={(e) => updateDayHours(index, 'close_time', e.target.value)}
                      className="px-3 py-1.5 bg-white/60 backdrop-blur-glass-chip border border-glass-border-input rounded-xl text-deep-charcoal text-sm focus:outline-none focus:ring-2 focus:ring-burgundy"
                    />
                  </>
                )}
              </div>
              {hoursErrors[day.day] && (
                <p className="text-xs text-red-600 mt-1">{hoursErrors[day.day]}</p>
              )}
            </div>
          ))}
        </div>

        {/* Service periods explainer for "Lunch & Dinner" service type.
            Audit BUG #4: the panel previously read like a contract ("Service
            Periods (based on first open day): Lunch 12:00-15:30 / Break /
            Dinner 19:00-23:00") even though the hours editor below shows ONE
            continuous range. That disconnect made users think the break was
            real and saved — it wasn't. Honest framing: these are example
            split times, fine-tunable later in Settings. */}
        {selectedServiceType === 'lunch_dinner' && (
          <div className="mt-3 p-3 bg-white/40 backdrop-blur-glass-chip rounded-xl border border-glass-border-dark">
            <p className="text-xs text-stone-gray mb-2">
              {t('onboarding.servicePeriodsExampleLabel', 'Typical split (you can fine-tune in Settings)')}
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="px-2 py-1 text-xs bg-burgundy/10 text-burgundy border border-burgundy/20 rounded-lg font-medium">
                {t('onboarding.lunch')}: 12:00 – 15:30
              </span>
              <span className="px-2 py-1 text-xs bg-white/50 backdrop-blur-glass-chip text-muted-stone border border-glass-border-dark rounded-xl">
                {t('onboarding.break')}: 15:30 – 19:00
              </span>
              <span className="px-2 py-1 text-xs bg-burgundy/10 text-burgundy border border-burgundy/20 rounded-lg font-medium">
                {t('onboarding.dinner')}: 19:00 – 23:00
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Average Dining Duration */}
      <div>
        <label htmlFor="average_dining_duration" className="block text-sm font-semibold text-deep-charcoal mb-2">
          {t('onboarding.avgDiningDuration')}
        </label>
        <select
          id="average_dining_duration"
          value={data.average_dining_duration}
          onChange={(e) => updateData({ average_dining_duration: parseInt(e.target.value) })}
          className="w-full px-4 py-3 bg-white/60 backdrop-blur-glass-chip border border-glass-border-input rounded-xl text-deep-charcoal appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-burgundy focus:border-transparent transition-all"
        >
          <option value={60}>{t('onboarding.duration60')}</option>
          <option value={90}>{t('onboarding.duration90')}</option>
          <option value={120}>{t('onboarding.duration120')}</option>
          <option value={150}>{t('onboarding.duration150')}</option>
        </select>
        <p className="mt-1 text-xs text-stone-gray">{t('onboarding.durationHint')}</p>
      </div>

      {/* Actions */}
      <div className="flex justify-between pt-4">
        <button
          onClick={onBack}
          className="px-6 py-3 bg-white/60 backdrop-blur-glass-chip hover:bg-white/85 border border-glass-border-dark text-deep-charcoal font-semibold rounded-xl transition-all flex items-center gap-2"
        >
          <ThiingsIcon name="chevron-left" pxSize={20} />
          {t('onboarding.back')}
        </button>
        <button
          onClick={handleContinue}
          className="px-8 py-3 bg-burgundy hover:bg-burgundy-dark text-white font-bold rounded-xl flex items-center gap-2 transition-all duration-300"
        >
          {t('onboarding.continue')}
          <ThiingsIcon name="chevron-right" pxSize={20} />
        </button>
      </div>
    </motion.div>
  );
}
