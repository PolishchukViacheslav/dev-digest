'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';

interface AcceptRateProps {
  accepted: number;
  dismissed: number;
  pending?: number;
  compact?: boolean;
}

export function AcceptRate({ accepted, dismissed, pending = 0, compact = false }: AcceptRateProps) {
  const t = useTranslations('agentPerformance');

  const triaged = accepted + dismissed;
  const rate = triaged === 0 ? null : accepted / triaged;

  const ratePercent = rate === null ? null : Math.round(rate * 100);
  const ratioText = rate === null ? '—' : `${ratePercent}%`;

  const colorClass = rate === null ? '' : rate >= 0.6 ? 'text-green-600' : 'text-amber-600';

  if (rate === null) {
    return (
      <div className={compact ? 'text-sm' : ''}>
        <span className="font-medium">—</span>
        <span className="text-muted-foreground ml-1">{t('noTriagedFindings')}</span>
      </div>
    );
  }

  if (compact) {
    return (
      <div className="text-sm">
        <span className={`font-medium ${colorClass}`}>{ratioText}</span>
        <span className="text-muted-foreground ml-1">
          · {accepted}/{triaged} {t('triaged')}
        </span>
        {pending > 0 && (
          <span className="text-muted-foreground ml-1">
            · {pending} {t('untriaged')}
          </span>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className={`text-lg font-semibold ${colorClass}`}>{ratioPercent}%</div>
      <div className="text-sm text-muted-foreground">
        {accepted}/{triaged} {t('triaged')}
        {pending > 0 && ` · ${pending} untriaged`}
      </div>
    </div>
  );
}
