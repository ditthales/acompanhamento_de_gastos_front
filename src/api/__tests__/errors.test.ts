import { describe, expect, it, vi } from 'vitest';
import { ptBR } from '@/i18n/pt-BR';
import { ApiError, applyFieldErrors, errorMessage, toFieldPath } from '../errors';

const make = (init: Partial<ConstructorParameters<typeof ApiError>[0]> & { code: string }) =>
  new ApiError({ status: 409, message: `servidor: ${init.code}`, ...init });

describe('errorMessage', () => {
  it.each([
    ['CYCLE_CLOSED', 'Este ciclo está fechado. Reabra o ciclo para editar.'],
    ['DUPLICATE_NAME', 'Já existe um item com esse nome.'],
    ['DUPLICATE_CODE', 'Já existe um item com esse código.'],
    ['OPEN_CYCLE_EXISTS', 'Já existe um ciclo atual. Deseja fechá-lo e abrir este?'],
    ['REFERENCE_MONTH_TAKEN', 'Já existe um ciclo para esse mês.'],
    ['RATE_LIMITED', 'Muitas tentativas. Tente de novo em alguns minutos.'],
  ])('conhece %s', (code, expected) => {
    expect(errorMessage(make({ code }))).toBe(expected);
  });

  it.each(['INTERNAL', 'TIMEOUT', 'NETWORK'])(
    '%s mostra a mensagem genérica com o código para suporte',
    (code) => {
      expect(errorMessage(make({ code, status: 500, requestId: 'req-9' }))).toBe(
        'Algo deu errado. Tente de novo. Código: req-9',
      );
    },
  );

  it('rede fora sem request_id mostra só a mensagem genérica', () => {
    expect(errorMessage(make({ code: 'NETWORK', status: 0 }))).toBe(
      'Algo deu errado. Tente de novo.',
    );
  });

  it('cai no message do servidor para códigos que não conhece', () => {
    expect(errorMessage(make({ code: 'CYCLE_OVERLAP' }))).toBe('servidor: CYCLE_OVERLAP');
  });

  it('422 com details[0].issue conhecido usa a mensagem do issue, não a do code', () => {
    const error = make({
      status: 422,
      code: 'BUSINESS_RULE',
      details: [{ issue: 'nothing_to_settle' }],
    });
    expect(errorMessage(error)).toBe(ptBR.apiErrors.issues.nothing_to_settle);
  });

  it('issue desconhecido cai no code e depois no message', () => {
    const error = make({ status: 422, code: 'BUSINESS_RULE', details: [{ issue: 'xyz' }] });
    expect(errorMessage(error)).toBe('servidor: BUSINESS_RULE');
  });

  it('a tela pode acrescentar mensagens por issue e por code', () => {
    const error = make({
      status: 422,
      code: 'BUSINESS_RULE',
      details: [{ issue: 'plan_cancelled' }],
    });
    expect(errorMessage(error, { issues: { plan_cancelled: 'Parcelamento cancelado.' } })).toBe(
      'Parcelamento cancelado.',
    );
    expect(
      errorMessage(make({ code: 'CYCLE_OVERLAP' }), { codes: { CYCLE_OVERLAP: 'Datas!' } }),
    ).toBe('Datas!');
  });

  it('erro que não é da API vira a mensagem genérica', () => {
    expect(errorMessage(new Error('boom'))).toBe('Algo deu errado. Tente de novo.');
  });
});

describe('applyFieldErrors', () => {
  it('liga cada details com field ao setError', () => {
    const setError = vi.fn();
    const error = make({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: [
        { field: 'participants.1.percent', issue: 'Too big' },
        { field: 'occurred_on', issue: 'required' },
        { issue: 'sem campo' },
      ],
    });

    expect(applyFieldErrors(error, setError)).toBe(2);
    expect(setError).toHaveBeenCalledWith('participants.1.percent', {
      type: 'server',
      message: 'Valor inválido.',
    });
    expect(setError).toHaveBeenCalledWith('occurred_on', {
      type: 'server',
      message: 'Campo obrigatório.',
    });
  });

  it('usa a mensagem do code no campo (DUPLICATE_NAME, REFERENCE_MONTH_TAKEN)', () => {
    const setError = vi.fn();
    applyFieldErrors(
      make({
        code: 'REFERENCE_MONTH_TAKEN',
        details: [{ field: 'reference_month', issue: 'taken' }],
      }),
      setError,
    );
    expect(setError).toHaveBeenCalledWith('reference_month', {
      type: 'server',
      message: 'Já existe um ciclo para esse mês.',
    });
  });

  it('não faz nada com erro que não é da API', () => {
    const setError = vi.fn();
    expect(applyFieldErrors(new Error('x'), setError)).toBe(0);
    expect(setError).not.toHaveBeenCalled();
  });

  it('converte caminho com barra para ponto', () => {
    expect(toFieldPath('/participants/1/percent')).toBe('participants.1.percent');
    expect(toFieldPath('name')).toBe('name');
  });
});
