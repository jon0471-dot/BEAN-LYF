export const HUMAN_IMAGE_CONSENT_VERSION=1;
export function createHumanImageConsent({assetId,confirmedPermission,confirmedAt,consentVersion=HUMAN_IMAGE_CONSENT_VERSION}) {
  if(typeof assetId!=="string"||!/^[a-zA-Z0-9._-]{1,128}$/.test(assetId)) throw new Error("consent asset ID is invalid");
  if(confirmedPermission!==true) throw new Error("affirmative ownership or permission confirmation is required");
  const time=Date.parse(confirmedAt);
  if(!Number.isFinite(time)) throw new Error("consent timestamp is invalid");
  if(consentVersion!==HUMAN_IMAGE_CONSENT_VERSION) throw new Error("consent version is unsupported");
  return Object.freeze({assetId,consentVersion,confirmedAt:new Date(time).toISOString(),confirmedPermission:true});
}
export function hasCurrentHumanImageConsent(record,assetId) {
  return !!record&&record.assetId===assetId&&record.consentVersion===HUMAN_IMAGE_CONSENT_VERSION&&record.confirmedPermission===true&&Number.isFinite(Date.parse(record.confirmedAt));
}
