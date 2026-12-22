import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TestarNoMeuWhatsApp from '../TestarNoMeuWhatsApp';

/**
 * O que estes testes prendem, além do caminho felizmente óbvio:
 *  - a UI não PROMETE conversa de volta (o envio funciona; o diálogo não);
 *  - a mensagem de bloqueio do servidor é mostrada como está — é ela que diz
 *    ao dono se é só esperar alguns minutos;
 *  - número incompleto não dispara requisição, porque cada envio custa dinheiro.
 */

const { mockTapped } = vi.hoisted(() => ({ mockTapped: vi.fn() }));
vi.mock('../../../lib/analytics', () => ({ trackWhatsAppTapped: mockTapped }));

const ok = (can_reply = false) => () => Promise.resolve({
  ok: true, json: () => Promise.resolve({ success: true, data: { sent_to: '5511****88', can_reply } }),
} as Response);

const falha = (error: string, status = 429) => Promise.resolve({
  ok: false, status, json: () => Promise.resolve({ success: false, error }),
} as Response);

beforeEach(() => {
  vi.restoreAllMocks();
  mockTapped.mockReset();
});

const renderizar = () =>
  render(<TestarNoMeuWhatsApp demoToken="tok-secreto" restaurantId="r-1" restaurantName="Mocotó" lang="pt-BR" />);

describe('TestarNoMeuWhatsApp', () => {
  it('envia o número só com dígitos e confirma na tela', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(ok());
    renderizar();

    await userEvent.type(screen.getByLabelText(/seu número/i), '+55 (11) 99999-8888');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));

    await waitFor(() => expect(screen.getByText(/mensagem encaminhada/i)).toBeInTheDocument());
    const corpo = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(corpo.phone).toBe('5511999998888');
    expect(corpo.restaurant_id).toBe('r-1');
    expect(corpo.token).toBe('tok-secreto');
  });

  it('sem token do demo nada é mostrado: o servidor recusaria o envio', () => {
    const { container } = render(<TestarNoMeuWhatsApp restaurantId="r-1" restaurantName="Mocotó" lang="pt-BR" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('número incompleto não dispara requisição — envio custa dinheiro', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(ok());
    renderizar();

    await userEvent.type(screen.getByLabelText(/seu número/i), '1199');
    expect(screen.getByRole('button', { name: /enviar/i })).toBeDisabled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('mostra a mensagem EXATA do servidor quando um limite bloqueia', async () => {
    // Texto genérico esconderia do dono que basta esperar alguns minutos.
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      falha('Já enviamos um teste para esse número. Aguarde alguns minutos antes de pedir outro.'));
    renderizar();

    await userEvent.type(screen.getByLabelText(/seu número/i), '5511999998888');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));

    await waitFor(() => expect(screen.getByText(/aguarde alguns minutos/i)).toBeInTheDocument());
  });

  it('falha de rede não deixa o botão travado em "Enviando…"', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.reject(new Error('offline')));
    renderizar();

    await userEvent.type(screen.getByLabelText(/seu número/i), '5511999998888');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));

    await waitFor(() => expect(screen.getByText(/sem conexão/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /enviar/i })).toBeEnabled();
  });

  it('não promete diálogo ANTES de enviar — só o backend sabe se vinculou', async () => {
    renderizar();
    expect(screen.queryByText(/responda por lá/i)).not.toBeInTheDocument();
  });

  it('can_reply=true CONVIDA a responder — o vínculo com o demo funcionou', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(ok(true));
    renderizar();

    await userEvent.type(screen.getByLabelText(/seu número/i), '5511999998888');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));

    await waitFor(() => expect(screen.getByText(/responda por lá/i)).toBeInTheDocument());
    expect(screen.getByText(/a ia do seu restaurante/i)).toBeInTheDocument();
  });

  it('can_reply=false NÃO convida — vínculo recusado (ex: número de cliente real)', async () => {
    // A promessa seria falsa: a resposta cairia no fluxo normal e ninguém
    // atenderia como o demo. Pior decepção possível no pico de interesse.
    vi.spyOn(globalThis, 'fetch').mockImplementation(ok(false));
    renderizar();

    await userEvent.type(screen.getByLabelText(/seu número/i), '5511999998888');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));

    await waitFor(() => expect(screen.getByText(/mensagem encaminhada/i)).toBeInTheDocument());
    expect(screen.queryByText(/responda por lá/i)).not.toBeInTheDocument();
  });

  it('usa espanhol em toda a experiência e não afirma entrega antes do webhook', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(ok(true));
    render(<TestarNoMeuWhatsApp demoToken="tok-secreto" restaurantId="r-1" restaurantName="Casa Paco" lang="es-ES" />);

    expect(screen.getByText('Pruébalo en tu propio WhatsApp')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Tu número de WhatsApp'), '+34 600 123 456');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    await waitFor(() => expect(screen.getByText(/solicitud de envío aceptada/i)).toBeInTheDocument());
    expect(screen.getByText(/si llega, responde/i)).toBeInTheDocument();
    expect(screen.queryByText(/entregado|delivered/i)).not.toBeInTheDocument();
  });

  it('usa inglês e deixa claro que a mensagem foi solicitada, não entregue', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(ok(false));
    render(<TestarNoMeuWhatsApp demoToken="tok-secreto" restaurantId="r-1" restaurantName="The Table" lang="en-US" />);

    await userEvent.type(screen.getByLabelText('Your WhatsApp number'), '+1 555 123 4567');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(screen.getByText(/message submitted/i)).toBeInTheDocument());
    expect(screen.getByText(/platform number/i)).toBeInTheDocument();
  });

  it('traduz o limite do servidor sem perder o tempo de espera', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ success: false, code: 'PHONE_COOLDOWN', error: 'Aguarde para tentar de novo.', retryAfter: 125 }),
    } as Response));
    render(<TestarNoMeuWhatsApp demoToken="tok-secreto" restaurantId="r-1" restaurantName="Casa Paco" lang="es-ES" />);

    await userEvent.type(screen.getByLabelText('Tu número de WhatsApp'), '+34 600 123 456');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    await waitFor(() => expect(screen.getByText(/3 minutos/i)).toBeInTheDocument());
    expect(screen.queryByText(/aguarde para tentar/i)).not.toBeInTheDocument();
  });

  it('demo vencido (404 do servidor): mostra a linha de erro do próprio box, sem travar o botão', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve({
      ok: false, status: 404,
      json: () => Promise.resolve({ success: false, code: 'DEMO_NOT_FOUND', error: 'Demo não encontrado.' }),
    } as Response));
    renderizar();

    await userEvent.type(screen.getByLabelText(/seu número/i), '5511999998888');
    await userEvent.click(screen.getByRole('button', { name: /enviar/i }));

    await waitFor(() => expect(screen.getByText('Demo não encontrado.')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /enviar/i })).toBeEnabled();
  });

  it('demo vencido em inglês: texto traduzido, não o português do servidor', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve({
      ok: false, status: 404,
      json: () => Promise.resolve({ success: false, code: 'DEMO_NOT_FOUND', error: 'Demo não encontrado.' }),
    } as Response));
    render(<TestarNoMeuWhatsApp demoToken="tok-secreto" restaurantName="Casa" lang="en" />);

    await userEvent.type(screen.getByLabelText(/your whatsapp number/i), '15551234567');
    await userEvent.click(screen.getByRole('button', { name: /send/i }));

    await waitFor(() => expect(screen.getByText(/demo link expired/i)).toBeInTheDocument());
  });
});

describe('o código que prova que o telefone é do visitante', () => {
  const responder = (data: Record<string, unknown>) => vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data }) } as Response));

  const pedir = async (lang: string) => {
    render(<TestarNoMeuWhatsApp demoToken="tok-secreto" restaurantName="Casa" lang={lang} />);
    await userEvent.type(screen.getByRole('textbox'), '5511999998888');
    await userEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
  };

  it.each([
    ['pt-BR', 'Responda no WhatsApp com o código 4821'],
    ['en', 'Reply on WhatsApp with the code 4821'],
    ['es', 'Responde en WhatsApp con el código 4821'],
  ])('%s: pede o código, fácil de ler e de selecionar', async (lang, frase) => {
    responder({ can_reply: true, verified: false, code: '4821' });
    await pedir(lang);

    const codigo = screen.getByText('4821');
    expect(codigo).toHaveClass('select-all');
    // Gravação de sessão: PostHog bloqueia por classe, Sentry mascara por atributo.
    expect(codigo).toHaveClass('ph-no-capture');
    expect(codigo).toHaveAttribute('data-sentry-mask');
    expect(codigo.closest('p')?.textContent).toBe(frase);
  });

  it('telefone já verificado não pede código', async () => {
    responder({ can_reply: true, verified: true });
    await pedir('pt-BR');
    expect(screen.queryByText(/código/i)).not.toBeInTheDocument();
  });

  it('sem vínculo a resposta não chega ao teste: não pede código', async () => {
    responder({ can_reply: false, verified: false, code: '4821' });
    await pedir('pt-BR');
    expect(screen.queryByText(/código/i)).not.toBeInTheDocument();
  });
});

describe('uma instrução de cada vez', () => {
  const responder = (ok: boolean, body: Record<string, unknown>) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve({ ok, status: ok ? 200 : 429, json: () => Promise.resolve(body) } as Response));

  const pedir = async (lang: string) => {
    const view = render(<TestarNoMeuWhatsApp demoToken="tok-secreto" restaurantName="Casa" lang={lang} />);
    await userEvent.type(screen.getByRole('textbox'), '5511999998888');
    await userEvent.click(screen.getByRole('button'));
    return view;
  };

  it.each([
    ['pt-BR', /depois do código, escreva/i],
    ['en', /after the code, write/i],
    ['es', /después del código, escribe/i],
  ])('%s: primeiro o código, depois o exemplo de reserva', async (lang, exemplo) => {
    responder(true, { success: true, data: { can_reply: true, verified: false, code: '4821' } });
    const { container } = await pedir(lang);

    const depois = await screen.findByText(exemplo);
    expect(screen.getByText('4821').compareDocumentPosition(depois) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent).not.toContain('—');
  });

  it('telefone verificado vê só o exemplo', async () => {
    responder(true, { success: true, data: { can_reply: true, verified: true } });
    await pedir('pt-BR');
    expect(await screen.findByText(/responda por lá/i)).toBeInTheDocument();
    expect(screen.queryByText(/código/i)).not.toBeInTheDocument();
  });

  it.each([
    ['pt-BR', 'A mensagem já foi enviada. Responda a ela no WhatsApp com o código 4821'],
    ['en', 'The message was already sent. Reply to it on WhatsApp with the code 4821'],
    ['es', 'El mensaje ya se envió. Respóndelo en WhatsApp con el código 4821'],
  ])('%s: número em espera com código mostra a mesma caixa', async (lang, frase) => {
    responder(false, { success: false, code: 'PHONE_COOLDOWN', error: 'Aguarde.', retryAfter: 900, data: { code: '4821' } });
    await pedir(lang);

    const codigo = await screen.findByText('4821');
    expect(codigo.closest('p')?.textContent).toBe(frase);
    expect(codigo).toHaveClass('ph-no-capture');
    expect(codigo).toHaveAttribute('data-sentry-mask');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    // Nada foi enviado agora: a frase de "encaminhada" seria falsa.
    expect(screen.queryByText(/encaminhada|submitted|aceptada|Aguarde/i)).not.toBeInTheDocument();
  });
});
