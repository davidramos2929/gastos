// Bloqueo con Face ID mediante una llave de acceso (WebAuthn) del propio iPhone.
// No hay servidor: solo se usa para que iOS compruebe que eres tú antes de enseñar la app.

const aleatorio = (n) => crypto.getRandomValues(new Uint8Array(n));

export const disponible = () => Boolean(window.PublicKeyCredential && navigator.credentials);

/** El iPhone marca si de verdad comprobó Face ID o el código. */
function exigirVerificacion(datos) {
  if (!(new Uint8Array(datos)[32] & 0x04)) throw new Error('No se ha comprobado tu identidad.');
}

/** Crear la llave ya pide Face ID o el código. Devuelve su identificador. */
export async function crearLlave() {
  const llave = await navigator.credentials.create({
    publicKey: {
      challenge: aleatorio(32),
      rp: { name: 'Gastos' },
      // Siempre el mismo identificador: una llave nueva sustituye a la anterior.
      user: { id: new TextEncoder().encode('gastos-bloqueo'), name: 'Gastos', displayName: 'Gastos' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      timeout: 60_000,
    },
  });
  exigirVerificacion(llave.response.getAuthenticatorData());
  return new Uint8Array(llave.rawId);
}

export async function comprobarLlave(id, signal) {
  const respuesta = await navigator.credentials.get({
    signal,
    publicKey: {
      challenge: aleatorio(32),
      allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60_000,
    },
  });
  exigirVerificacion(respuesta.response.authenticatorData);
}
