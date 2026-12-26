import React, { useState } from 'react';
import { Check, Copy, Info, Smartphone } from 'lucide-react';
import {
  OFFICIAL_AIRTEL_MONEY_NUMBER,
  OFFICIAL_MOOV_MONEY_NUMBER,
  type FinanceSettings,
} from '../../types/finance';

interface OfficialPaymentChannelsCardProps {
  settings?: Pick<FinanceSettings, 'airtel_money_number' | 'moov_money_number'>;
  compact?: boolean;
}

export const OfficialPaymentChannelsCard: React.FC<OfficialPaymentChannelsCardProps> = ({
  settings,
  compact = false,
}) => {
  const [copiedKey, setCopiedKey] = useState<'airtel' | 'moov' | null>(null);

  const airtelNumber = settings?.airtel_money_number || OFFICIAL_AIRTEL_MONEY_NUMBER;
  const moovNumber = settings?.moov_money_number || OFFICIAL_MOOV_MONEY_NUMBER;

  const handleCopy = async (key: 'airtel' | 'moov', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      // Presse-papiers indisponible dans ce contexte : aucun blocage UI
    }
  };

  return (
    <section
      aria-label="Informations de versement"
      className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden"
    >
      <div className={`flex flex-wrap items-center justify-between gap-2 ${compact ? 'px-4 py-3' : 'px-5 py-3.5'} border-b border-[var(--ws-border)] bg-[#F8F6F0] dark:bg-[#15191E]`}>
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-[#1B4332] dark:text-[#E2C374] shrink-0" />
          <h2 className={`font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] ${compact ? 'text-base' : 'text-lg'}`}>
            Informations de versement
          </h2>
        </div>
        <span className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA]">
          Comptes officiels Mobile Money de l’institution
        </span>
      </div>

      <div className={`${compact ? 'p-4' : 'p-5'} space-y-3`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Airtel Money */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#DC2626]/25 bg-[#FEF2F2]/60 dark:bg-[#2B1414]/60">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#991B1B] dark:text-[#FCA5A5]">
                Airtel Money
              </p>
              <p className="font-mono text-lg sm:text-xl font-bold tracking-wider text-[#111411] dark:text-[#F8F6F0] mt-0.5 tabular-nums">
                {airtelNumber}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('airtel', airtelNumber)}
              aria-label={`Copier le numéro Airtel Money ${airtelNumber}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-lg border border-[#DC2626]/30 bg-white dark:bg-[#1A1F25] text-[#991B1B] dark:text-[#FCA5A5] hover:bg-[#FEE2E2] dark:hover:bg-[#3A1614] cursor-pointer shrink-0 transition-colors"
            >
              {copiedKey === 'airtel' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copié
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copier
                </>
              )}
            </button>
          </div>

          {/* Moov Money */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-[#1D4ED8]/25 bg-[#EFF6FF]/70 dark:bg-[#132038]/60">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1E40AF] dark:text-[#93C5FD]">
                Moov Money
              </p>
              <p className="font-mono text-lg sm:text-xl font-bold tracking-wider text-[#111411] dark:text-[#F8F6F0] mt-0.5 tabular-nums">
                {moovNumber}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('moov', moovNumber)}
              aria-label={`Copier le numéro Moov Money ${moovNumber}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-lg border border-[#1D4ED8]/30 bg-white dark:bg-[#1A1F25] text-[#1E40AF] dark:text-[#93C5FD] hover:bg-[#DBEAFE] dark:hover:bg-[#1B2E4E] cursor-pointer shrink-0 transition-colors"
            >
              {copiedKey === 'moov' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copié
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copier
                </>
              )}
            </button>
          </div>
        </div>

        <p className="flex items-start gap-2 text-[11px] text-[var(--ws-text-muted)] leading-relaxed">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#A68438]" />
          <span>
            Aucun paiement en ligne direct par passerelle ou API n’est effectué sur cette plateforme. Les membres versent directement sur l’un des deux numéros officiels ci-dessus. Chaque opération saisie reste <strong>en attente de vérification</strong> jusqu’à confirmation explicite par l’administration après contrôle du relevé réel.
          </span>
        </p>
      </div>
    </section>
  );
};
