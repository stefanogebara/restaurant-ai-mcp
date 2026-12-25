import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';

const FAQ_COUNT = 9;

function FAQItem({ questionKey, answerKey }: { questionKey: string; answerKey: string }) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();

  return (
    <div className="border-b border-glass-border-dark last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between w-full py-4 text-left text-sm font-medium text-deep-charcoal hover:text-burgundy transition-colors"
        aria-expanded={open}
      >
        {t(questionKey)}
        <ChevronDown
          className={`w-4 h-4 text-muted-stone flex-shrink-0 ml-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <div
        className={`overflow-hidden transition-all duration-200 ${open ? 'max-h-60 pb-4' : 'max-h-0'}`}
      >
        <p className="text-sm text-warm-stone leading-relaxed">{t(answerKey)}</p>
      </div>
    </div>
  );
}

export default function Footer() {
  const { t } = useTranslation();
  const currentYear = new Date().getFullYear();

  const faqKeys = Array.from({ length: FAQ_COUNT }, (_, i) => ({
    q: `landing.faq.q${i + 1}`,
    a: `landing.faq.a${i + 1}`,
  }));

  return (
    <footer className="border-t border-glass-border-dark">
      {/* FAQ Accordion */}
      <div className="max-w-3xl mx-auto px-6 sm:px-16 py-16">
        <h3 className="font-serif text-2xl text-deep-charcoal text-center mb-8">
          {t('landing.footer.faq', 'Frequently Asked Questions')}
        </h3>
        <div className="border-t border-glass-border-dark">
          {faqKeys.map((faq) => (
            <FAQItem key={faq.q} questionKey={faq.q} answerKey={faq.a} />
          ))}
        </div>
      </div>

      {/* Contact & company info — H25: previously empty footer hurt trust.
          Brazilian customers expect a CNPJ + contact email visible to take
          a SaaS purchase seriously. */}
      <div className="border-t border-glass-border-dark">
        <div className="max-w-3xl mx-auto px-6 sm:px-16 py-12 grid grid-cols-1 sm:grid-cols-3 gap-8">
          <div>
            <h4 className="text-xs tracking-wider uppercase text-deep-charcoal mb-1">
              {t('landing.footer.contact', 'Contact')}
            </h4>
            <a
              href="mailto:hello@seatable.one"
              className="flex min-h-[40px] items-center text-[13px] text-warm-stone hover:text-burgundy transition-colors"
            >
              hello@seatable.one
            </a>
            <p className="text-[13px] text-warm-stone">
              {t('landing.footer.responseTime', 'Reply within 24h')}
            </p>
          </div>
          <div>
            <h4 className="text-xs tracking-wider uppercase text-deep-charcoal mb-1">
              {t('landing.footer.product', 'Product')}
            </h4>
            <Link to="/live-demo" className="flex min-h-[40px] items-center text-[13px] text-warm-stone hover:text-burgundy transition-colors">
              {t('landing.nav.demo', 'Demo')}
            </Link>
            <Link to="/demo/setup" className="flex min-h-[40px] items-center text-[13px] text-warm-stone hover:text-burgundy transition-colors">
              {t('landing.nav.tryFree', 'Try free demo')}
            </Link>
            <Link to="/login" className="flex min-h-[40px] items-center text-[13px] text-warm-stone hover:text-burgundy transition-colors">
              {t('landing.nav.signIn', 'Sign in')}
            </Link>
          </div>
          <div>
            <h4 className="text-xs tracking-wider uppercase text-deep-charcoal mb-1">
              {t('landing.footer.legal', 'Legal')}
            </h4>
            <Link to="/privacy" className="flex min-h-[40px] items-center text-[13px] text-warm-stone hover:text-burgundy transition-colors">
              {t('landing.footer.privacy')}
            </Link>
            <Link to="/terms" className="flex min-h-[40px] items-center text-[13px] text-warm-stone hover:text-burgundy transition-colors">
              {t('landing.footer.terms')}
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-6 sm:px-16 py-8 border-t border-glass-border-dark">
        <div className="font-serif text-xl text-deep-charcoal">
          seatable<span className="text-burgundy">.</span>
        </div>
        <div className="text-center sm:text-right">
          <p className="text-[12px] text-muted-stone">
            &copy; {currentYear} Seatable. {t('landing.footer.tagline', 'AI-powered restaurant management.')}
          </p>
          {/* Legal entity — required for BR e-commerce trust + lets reviewers
              (e.g. WhatsApp display-name review) tie the "Seatable" brand to
              the registered business. Not translated: legal identifiers. */}
          <p className="text-[11px] text-muted-stone mt-1">
            Seatable &mdash; 65.087.663 Stefano Chap Chap Gebara &middot; CNPJ 65.087.663/0001-30 &middot; S&atilde;o Paulo, SP
          </p>
        </div>
      </div>
    </footer>
  );
}
