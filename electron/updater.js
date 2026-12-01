/** Community edition does not phone home. Signed installers are on the website. */

export async function checkForUpdate() {
  return null;
}

export function currentOffer() {
  return null;
}

export async function installUpdate() {
  return { ok: false, error: 'Download the current build from https://backup-master.ru/download/' };
}

export function scheduleUpdateChecks() {}
