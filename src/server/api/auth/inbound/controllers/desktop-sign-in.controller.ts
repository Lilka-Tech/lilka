import { randomBytes } from 'node:crypto';
import { BadRequestException, Body, Controller, Get, Param, Post, Res, ServiceUnavailableException } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { CompleteDesktopSignInSchema } from '../../domain/dtos/desktop-sign-in.input';
import { DesktopSignInService } from '../../domain/services/desktop-sign-in.service';

@Controller('v1/auth/desktop')
export class DesktopSignInController {
  constructor(private readonly handoff: DesktopSignInService) {}
  @Get('login/:requestId')
  async login(@Param('requestId') requestId: string, @Res() reply: FastifyReply) {
    await this.handoff.available(requestId);
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId || !/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(clientId))
      throw new ServiceUnavailableException('Google sign-in is not configured');
    const nonce = randomBytes(18).toString('base64');
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Lilka sign-in</title><style nonce="${nonce}">body{font:16px system-ui;max-width:32rem;margin:10vh auto;padding:24px;color:#172331}#status{white-space:pre-wrap}</style></head><body><h1>Sign in to Lilka</h1><p>Choose your Google account to connect the Lilka desktop app that opened this page.</p><div id="google"></div><p id="status" role="status">Loading Google sign-in…</p><script nonce="${nonce}">const requestId=${JSON.stringify(requestId)};const status=document.getElementById('status');const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.nonce=${JSON.stringify(nonce)};script.onload=()=>{status.textContent='';google.accounts.id.initialize({client_id:${JSON.stringify(clientId)},callback:async(response)=>{status.textContent='Confirming sign-in…';try{const result=await fetch('/v1/auth/desktop/complete',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({requestId,credential:response.credential})});if(!result.ok)throw new Error();document.getElementById('google').replaceChildren();status.textContent='Sign-in confirmed. Return to the Lilka desktop app. You can close this tab.';}catch{status.textContent='Sign-in could not be confirmed. Return to Lilka and start a new sign-in.';}}});google.accounts.id.renderButton(document.getElementById('google'),{theme:'outline',size:'large'});};script.onerror=()=>{status.textContent='Google sign-in could not load. Return to Lilka and try again.';};document.head.append(script);</script></body></html>`;
    return reply
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .header('x-frame-options', 'DENY')
      .header('cross-origin-opener-policy', 'same-origin-allow-popups')
      .header(
        'content-security-policy',
        `default-src 'none'; script-src 'nonce-${nonce}' https://accounts.google.com/gsi/client; style-src 'nonce-${nonce}' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com https://*.googleapis.com; img-src https://*.googleusercontent.com data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      )
      .type('text/html; charset=utf-8')
      .send(html);
  }
  @Post('complete')
  complete(@Body() body: unknown) {
    const parsed = CompleteDesktopSignInSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid desktop sign-in completion');
    return this.handoff.complete(parsed.data);
  }
}
