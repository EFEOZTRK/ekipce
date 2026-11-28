/**
 * Browser WebAuthn Passkey Helper (FaceID / TouchID / Fingerprint / Windows Hello)
 * Binds an employee's account to their physical mobile/device biometric authenticator.
 */

function bufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebAuthnSupported() {
  return Boolean(
    typeof window !== 'undefined' &&
      window.PublicKeyCredential &&
      navigator.credentials &&
      typeof navigator.credentials.create === 'function'
  );
}

export function getFriendlyDeviceName() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/iPhone/i.test(ua)) return 'iPhone (FaceID / TouchID)';
  if (/iPad/i.test(ua)) return 'iPad (FaceID / TouchID)';
  if (/Android/i.test(ua)) return 'Android Telefon (Parmak İzi / Yüz Tanıma)';
  if (/Mac/i.test(ua)) return 'Mac (TouchID)';
  if (/Win/i.test(ua)) return 'Windows Cihaz (Windows Hello)';
  return 'Biyometrik Cihaz';
}

/**
 * Registers a new platform biometric Passkey on the user's device and returns
 * `{ credentialId, publicKey, deviceName }`.
 */
export async function createDevicePasskey({ username = 'personel', displayName = 'Personel' } = {}) {
  if (!isWebAuthnSupported()) {
    throw new Error('Cihazınız veya tarayıcınız Parmak İzi / FaceID (WebAuthn) özelliğini desteklemiyor.');
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const userId = new Uint8Array(16);
  window.crypto.getRandomValues(userId);

  const publicKeyOptions = {
    challenge,
    rp: {
      name: 'ekipçe Personel Takip',
      id: window.location.hostname
    },
    user: {
      id: userId,
      name: String(username),
      displayName: String(displayName)
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 }, // ES256
      { type: 'public-key', alg: -257 } // RS256
    ],
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      userVerification: 'required',
      residentKey: 'preferred'
    },
    timeout: 60000,
    attestation: 'none'
  };

  const credential = await navigator.credentials.create({ publicKey: publicKeyOptions });
  if (!credential) {
    throw new Error('Parmak izi / FaceID doğrulaması tamamlanamadı.');
  }

  const credentialId = bufferToBase64Url(credential.rawId);
  let publicKey = credentialId;
  if (credential.response?.getPublicKey) {
    try {
      const pkBuf = credential.response.getPublicKey();
      if (pkBuf) publicKey = bufferToBase64Url(pkBuf);
    } catch (_) {}
  }

  const deviceName = getFriendlyDeviceName();
  try {
    localStorage.setItem(`ekipce_passkey_${username.toLowerCase()}`, credentialId);
  } catch (_) {}

  return {
    credentialId,
    publicKey,
    deviceName
  };
}

/**
 * Prompts the user's device for FaceID / Fingerprint verification against their registered `expectedCredentialId`.
 */
export async function verifyDevicePasskey(expectedCredentialId) {
  if (!isWebAuthnSupported()) {
    throw new Error('Bu cihazda Parmak İzi / FaceID doğrulaması kullanılamıyor.');
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const publicKeyOptions = {
    challenge,
    rpId: window.location.hostname,
    userVerification: 'required',
    timeout: 60000
  };

  if (expectedCredentialId) {
    try {
      publicKeyOptions.allowCredentials = [
        {
          id: base64UrlToUint8Array(expectedCredentialId),
          type: 'public-key',
          transports: ['internal']
        }
      ];
    } catch (_) {}
  }

  const assertion = await navigator.credentials.get({ publicKey: publicKeyOptions });
  if (!assertion) {
    throw new Error('Parmak İzi / FaceID doğrulaması iptal edildi.');
  }

  return bufferToBase64Url(assertion.rawId);
}
