import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PhoneInput, { COUNTRIES, validatePhoneNumber, validateFullPhoneNumber } from '../PhoneInput';

describe('PhoneInput', () => {
  const defaultProps = {
    value: '',
    onChange: vi.fn(),
  };

  it('renders with default label and country (Brazil)', () => {
    render(<PhoneInput {...defaultProps} />);
    expect(screen.getByText('Phone Number')).toBeInTheDocument();
    expect(screen.getByText('+55')).toBeInTheDocument();
  });

  it('renders with custom label', () => {
    render(<PhoneInput {...defaultProps} label="Contact Phone" />);
    expect(screen.getByText('Contact Phone')).toBeInTheDocument();
  });

  it('shows required asterisk when required', () => {
    render(<PhoneInput {...defaultProps} required />);
    expect(screen.getByText('*')).toBeInTheDocument();
  });

  it('uses specified defaultCountry', () => {
    render(<PhoneInput {...defaultProps} defaultCountry="US" />);
    expect(screen.getByText('+1')).toBeInTheDocument();
  });

  it('calls onChange with full international number on input', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput {...defaultProps} onChange={onChange} defaultCountry="US" />);

    const input = screen.getByRole('textbox');
    await user.type(input, '5551234567');

    // Should have been called with the full number
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1];
    expect(lastCall[0]).toBe('+1 5551234567');
    expect(lastCall[1]).toBe(true); // valid US number
  });

  it('strips non-numeric characters from input', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput {...defaultProps} onChange={onChange} defaultCountry="US" />);

    const input = screen.getByRole('textbox');
    await user.type(input, 'abc123');

    // Should only contain digits
    expect(input).toHaveValue('123');
  });

  it('validates phone number length (accepts landlines + mobiles, 7-15 digits)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput {...defaultProps} onChange={onChange} defaultCountry="BR" />);

    const input = screen.getByRole('textbox');

    // Too short — 6 digits
    await user.type(input, '112951');
    let lastCall = onChange.mock.calls[onChange.mock.calls.length - 1];
    expect(lastCall[1]).toBe(false);

    // BR landline (10 digits) — the regression we just fixed. Mocotó's real
    // Google-Maps number was rejected before f6f1310d8.
    await user.clear(input);
    await user.type(input, '1129513056');
    lastCall = onChange.mock.calls[onChange.mock.calls.length - 1];
    expect(lastCall[1]).toBe(true);

    // BR mobile (11 digits) — also valid
    await user.clear(input);
    await user.type(input, '11987654321');
    lastCall = onChange.mock.calls[onChange.mock.calls.length - 1];
    expect(lastCall[1]).toBe(true);
  });

  it('shows length-based warning for too-short number', async () => {
    const user = userEvent.setup();
    render(<PhoneInput {...defaultProps} defaultCountry="ES" />);

    const input = screen.getByRole('textbox');
    await user.type(input, '123');

    expect(
      screen.getByText(/too short/i)
    ).toBeInTheDocument();
  });

  it('shows error message when error prop is set', () => {
    render(<PhoneInput {...defaultProps} error="Phone is required" />);
    expect(screen.getByText('Phone is required')).toBeInTheDocument();
  });

  it('displays format hint for selected country', () => {
    render(<PhoneInput {...defaultProps} defaultCountry="US" />);
    expect(screen.getByText(/Format:.*\+1/)).toBeInTheDocument();
  });

  it('opens country dropdown on button click', async () => {
    const user = userEvent.setup();
    render(<PhoneInput {...defaultProps} />);

    // Click the country selector
    await user.click(screen.getByText('+55'));

    // Should show all countries
    expect(screen.getByText('United States')).toBeInTheDocument();
    expect(screen.getByText('France')).toBeInTheDocument();
    expect(screen.getByText('Japan')).toBeInTheDocument();
  });

  it('switches country when a different one is selected', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput {...defaultProps} onChange={onChange} defaultCountry="ES" />);

    // Open dropdown
    await user.click(screen.getByText('+34'));

    // Select UK
    await user.click(screen.getByText('United Kingdom'));

    // Should now show +44
    expect(screen.getByText('+44')).toBeInTheDocument();
  });

  it('shows placeholder for the selected country', () => {
    render(<PhoneInput {...defaultProps} defaultCountry="US" />);
    expect(screen.getByPlaceholderText('(555) 123-4567')).toBeInTheDocument();
  });

  it('has correct number of countries defined', () => {
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(30);
  });

  it('all countries have required fields', () => {
    for (const country of COUNTRIES) {
      expect(country.code).toBeTruthy();
      expect(country.name).toBeTruthy();
      expect(country.dial).toMatch(/^\+\d+$/);
      expect(country.flag).toBeTruthy();
      expect(country.pattern).toBeInstanceOf(RegExp);
      expect(country.placeholder).toBeTruthy();
      expect(country.format).toBeTruthy();
    }
  });

  it('rejects junk numbers in the component (prod bug: +55 00000000000 launched a restaurant)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput {...defaultProps} onChange={onChange} defaultCountry="BR" />);

    const input = screen.getByRole('textbox');
    await user.type(input, '00000000000');

    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1];
    expect(lastCall[1]).toBe(false);
  });
});

// Live check 28/12/2026: "+1 202 555 0123" typed into the host's booking form
// lost its "+" and went out as a Brazil number, "+55 12025550123".
describe('PhoneInput: a number typed with its own country code', () => {
  const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls[fn.mock.calls.length - 1];

  it('typed key by key, "+1 202 555 0123" becomes a United States number', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput value="" onChange={onChange} />);
    await user.type(screen.getByRole('textbox'), '+1 202 555 0123');
    expect(last(onChange)).toEqual(['+1 2025550123', true]);
    expect(screen.getByRole('button', { name: /United States \+1/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('2025550123');
  });

  it('pasted whole, a Portuguese number picks +351 and not a shorter code', () => {
    const onChange = vi.fn();
    render(<PhoneInput value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '+351 912 345 678' } });
    expect(last(onChange)).toEqual(['+351 912345678', true]);
  });

  it('a Brazil number typed with +55 stays a Brazil number, without the code twice', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput value="" onChange={onChange} />);
    await user.type(screen.getByRole('textbox'), '+55 11 91234-5678');
    expect(last(onChange)).toEqual(['+55 11912345678', true]);
  });

  it('a country code that is not in the list goes out as typed, never under +55', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput value="" onChange={onChange} />);
    await user.type(screen.getByRole('textbox'), '+7 912 345 67 89');
    expect(last(onChange)).toEqual(['+79123456789', true]);
  });

  it('a code typed half way is not sent as a valid number', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PhoneInput value="" onChange={onChange} />);
    await user.type(screen.getByRole('textbox'), '+3');
    expect(last(onChange)).toEqual(['+3', false]);
  });

  it('no dial code in the list is the start of another one', () => {
    for (const a of COUNTRIES) for (const b of COUNTRIES) {
      if (a.dial !== b.dial) expect(b.dial.startsWith(a.dial)).toBe(false);
    }
  });
});

describe('validatePhoneNumber', () => {
  it('rejects all-same-digit junk for every country', () => {
    expect(validatePhoneNumber('BR', '00000000000')).toBe(false);
    expect(validatePhoneNumber('US', '0000000000')).toBe(false);
    expect(validatePhoneNumber('ES', '111111111')).toBe(false);
  });

  it('keeps accepting BR landlines (Mocotó regression guard) and mobiles', () => {
    expect(validatePhoneNumber('BR', '1129513056')).toBe(true); // SP landline
    expect(validatePhoneNumber('BR', '11987654321')).toBe(true); // SP mobile
  });

  it('rejects implausible BR numbers', () => {
    expect(validatePhoneNumber('BR', '01987654321')).toBe(false); // DDD can't start with 0
    expect(validatePhoneNumber('BR', '10987654321')).toBe(false); // DDD can't end with 0
    expect(validatePhoneNumber('BR', '11887654321')).toBe(false); // 11 digits must be 9-prefixed mobile
    expect(validatePhoneNumber('BR', '119876543')).toBe(false); // 9 digits: neither landline nor mobile
    expect(validatePhoneNumber('BR', '118765432')).toBe(false);
  });

  it('stays length-only for countries without specific rules (no Mocotó-style over-blocking)', () => {
    expect(validatePhoneNumber('US', '5551234567')).toBe(true);
    expect(validatePhoneNumber('GB', '7911123456')).toBe(true);
    expect(validatePhoneNumber('IT', '0612345678')).toBe(true); // IT landlines keep leading 0
    expect(validatePhoneNumber('US', '555123')).toBe(false); // 6 digits, too short
  });
});

describe('validateFullPhoneNumber', () => {
  it('validates stored international numbers with spaces/dashes', () => {
    expect(validateFullPhoneNumber('+55 11 91234-5678')).toBe(true);
    expect(validateFullPhoneNumber('+55 1129513056')).toBe(true);
    expect(validateFullPhoneNumber('+1 5551234567')).toBe(true);
  });

  it('rejects the live prod junk number', () => {
    expect(validateFullPhoneNumber('+55 00000000000')).toBe(false);
  });

  it('rejects empty/garbage input', () => {
    expect(validateFullPhoneNumber('')).toBe(false);
    expect(validateFullPhoneNumber('not a phone')).toBe(false);
    expect(validateFullPhoneNumber('+55')).toBe(false);
  });

  it('falls back to length-only validation for unknown dial codes', () => {
    expect(validateFullPhoneNumber('+999 1234567')).toBe(true);
    expect(validateFullPhoneNumber('+999 123')).toBe(false);
  });
});
