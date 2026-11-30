export const PIN_KEY = 'absa.pin';
export const NAME_KEY = 'absa.tellerName';

export function staffSignedIn() {
  return Boolean(sessionStorage.getItem(PIN_KEY) && sessionStorage.getItem(NAME_KEY));
}