import api from './api';

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const pad = base64url.length % 4;
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + (pad === 2 ? '==' : pad === 3 ? '=' : '');
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const webAuthnService = {
  isSupported(): boolean {
    return typeof window !== 'undefined' && Boolean(window.PublicKeyCredential && navigator.credentials);
  },

  async registerPasskey(deviceName?: string): Promise<void> {
    if (!this.isSupported()) {
      throw new Error('Passkeys / WebAuthn are not supported on this browser or device.');
    }
    const optRes = await api.post('/auth/passkeys/register/options');
    const data = optRes.data?.data;
    if (!data?.challenge) throw new Error('Could not obtain passkey registration challenge.');

    const publicKey: PublicKeyCredentialCreationOptions = {
      challenge: base64UrlToBuffer(data.challenge),
      rp: { name: data.rpName || 'FinTrack Personal Finance' },
      user: {
        id: base64UrlToBuffer(data.userId),
        name: data.userEmail,
        displayName: data.userName || data.userEmail
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },  // ES256
        { type: 'public-key', alg: -257 } // RS256
      ],
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred'
      },
      timeout: 60000
    };

    const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
    if (!cred) throw new Error('Passkey creation was cancelled.');

    const attResp = cred.response as AuthenticatorAttestationResponse;
    const transports = typeof (attResp as any).getTransports === 'function'
      ? ((attResp as any).getTransports() as string[]).join(',')
      : '';

    await api.post('/auth/passkeys/register/finish', {
      signedChallengeToken: data.signedChallengeToken,
      credentialId: cred.id,
      publicKeyBase64: bufferToBase64Url(attResp.attestationObject),
      clientDataJSON: bufferToBase64Url(attResp.clientDataJSON),
      deviceName: deviceName?.trim() || 'Passkey / Security Key',
      transports
    });
  },

  async loginWithPasskey(email: string): Promise<any> {
    if (!this.isSupported()) {
      throw new Error('Passkeys / WebAuthn are not supported on this browser or device.');
    }
    const optRes = await api.post('/auth/passkeys/login/options', { email: email.trim().toLowerCase() });
    const data = optRes.data?.data;
    if (!data?.challenge || !Array.isArray(data.allowCredentialIds)) {
      throw new Error('No passkey found for this account.');
    }

    const publicKey: PublicKeyCredentialRequestOptions = {
      challenge: base64UrlToBuffer(data.challenge),
      allowCredentials: data.allowCredentialIds.map((id: string) => ({
        type: 'public-key' as const,
        id: base64UrlToBuffer(id)
      })),
      userVerification: 'preferred',
      timeout: 60000
    };

    const assertion = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
    if (!assertion) throw new Error('Passkey sign-in was cancelled.');

    const authResp = assertion.response as AuthenticatorAssertionResponse;
    const res = await api.post('/auth/passkeys/login/finish', {
      signedChallengeToken: data.signedChallengeToken,
      credentialId: assertion.id,
      clientDataJSON: bufferToBase64Url(authResp.clientDataJSON),
      authenticatorData: bufferToBase64Url(authResp.authenticatorData)
    });
    return res.data;
  }
};
