import { UnstyledButton, VisuallyHidden } from '@mantine/core';
import { IconArrowRight, IconChevronDown } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { t } from '@/i18n/pt-BR';
import type { Described, DescribedEvent, FieldChange } from '../lib/describe-change';
import classes from './Audit.module.css';

/** "R$ 48,90 → R$ 84,90"; ao criar ou excluir, só o valor que há. */
function Values({ before, after }: Pick<FieldChange, 'before' | 'after'>) {
  if (before === null || after === null) {
    return <span className={classes.now}>{after ?? before}</span>;
  }
  return (
    <span>
      <span className={classes.was}>{before}</span>
      <IconArrowRight size={14} stroke={1.75} className={classes.arrow} aria-hidden="true" />
      <VisuallyHidden> {t('audit.becomes')} </VisuallyHidden>
      <span className={classes.now}>{after}</span>
    </span>
  );
}

/** O que a frase já diz ser: "mudou Mercado: R$ 48,90 → R$ 84,90". */
const SAID = [t('audit.fields.amount_cents'), t('audit.fields.planned_cents')];

/** A frase com o nome do item em destaque. Sem `who` (nos detalhes), começa com maiúscula. */
function Sentence({
  who,
  change: { text, subject, headline },
  summary,
}: {
  who?: string;
  change: Described;
  summary?: string | null;
}) {
  const at = subject === '' ? -1 : text.indexOf(subject);
  const [start, end] = at === -1 ? [text, ''] : [text.slice(0, at), text.slice(at)];
  return (
    <>
      {who === undefined ? start.charAt(0).toUpperCase() + start.slice(1) : `${who} ${start}`}
      {end && (
        <>
          <strong className={classes.subject}>{subject}</strong>
          {end.slice(subject.length)}
        </>
      )}
      {headline && (
        <>
          {': '}
          {headline.label && !SAID.includes(headline.label) && (
            <>{headline.label.charAt(0).toLowerCase() + headline.label.slice(1)} </>
          )}
          <Values {...headline} />
        </>
      )}
      {summary && ` (${summary})`}
    </>
  );
}

function Fields({ fields }: { fields: readonly FieldChange[] }) {
  return (
    <dl className={classes.fields}>
      {fields.map((field, index) => (
        <div key={index} className={classes.field}>
          <dt>{field.label}</dt>
          <dd>
            <Values {...field} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Uma linha do histórico (FE-130): tudo o que uma requisição mudou. O valor de antes fica à vista; o que
 * mudou por consequência e os campos do que foi criado ou excluído abrem em "Ver detalhes".
 */
export function AuditEvent({
  event,
  at,
}: {
  event: DescribedEvent;
  at: { iso: string; time: string };
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { who, origin, lead, summary, others } = event;
  const hasFields = lead.fields.length > 0;
  const hidden = others.length > 0 || (hasFields && !lead.edited);

  return (
    <li className={classes.event}>
      <time dateTime={at.iso} className={classes.time}>
        {at.time}
      </time>
      <div className={classes.body}>
        <p id={`${id}-text`} className={classes.text}>
          <Sentence who={who} change={lead} summary={summary} />
        </p>
        {hasFields && lead.edited && <Fields fields={lead.fields} />}
        <div className={classes.foot}>
          <span>{origin}</span>
          {hidden && (
            <UnstyledButton
              className={classes.toggle}
              aria-expanded={open}
              aria-controls={open ? `${id}-details` : undefined}
              aria-describedby={`${id}-text`}
              onClick={() => setOpen((v) => !v)}
            >
              {t(open ? 'audit.hideDetails' : 'audit.details')}
              <IconChevronDown
                size={16}
                aria-hidden="true"
                className={classes.chevron}
                data-open={open || undefined}
              />
            </UnstyledButton>
          )}
        </div>
        {open && (
          <div id={`${id}-details`} className={classes.details}>
            {hasFields && !lead.edited && <Fields fields={lead.fields} />}
            {others.length > 0 && (
              <ul className={classes.others}>
                {others.map((change, index) => (
                  <li key={index}>
                    <Sentence change={change} />
                    {change.edited && change.fields.length > 0 && <Fields fields={change.fields} />}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
