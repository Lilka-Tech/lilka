import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { BadRequestException, Injectable } from '@nestjs/common';

@Injectable()
export class EgressPolicyService {
  async assertAllowed(rawUrl: string, allowedDomains: string[]): Promise<URL> {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || url.username || url.password) throw new BadRequestException('Only credential-free HTTPS destinations are allowed');
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!allowedDomains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))) {
      throw new BadRequestException('Destination domain is not allowlisted');
    }
    const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true, verbatim: true });
    if (addresses.some(({ address }) => this.isPrivate(address))) throw new BadRequestException('Private and metadata destinations are blocked');
    return url;
  }

  private isPrivate(ip: string): boolean {
    if (ip === '::1' || ip === '0.0.0.0' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) return true;
    const v4 = ip
      .replace(/^::ffff:/, '')
      .split('.')
      .map(Number);
    if (v4.length !== 4 || v4.some(Number.isNaN)) return false;
    return (
      v4[0] === 10 ||
      v4[0] === 127 ||
      v4[0] === 0 ||
      (v4[0] === 169 && v4[1] === 254) ||
      (v4[0] === 172 && v4[1] >= 16 && v4[1] <= 31) ||
      (v4[0] === 192 && v4[1] === 168)
    );
  }
}
