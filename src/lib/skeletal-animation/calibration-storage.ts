import {
  readCalibrationDocument,
  type CalibrationDocument,
} from "./calibration";
const KEY = "motion-lab-rig-calibrations-v1";
export function loadSavedCalibration(
  fingerprint: string,
  names: string[],
): CalibrationDocument | null {
  try {
    const entries = JSON.parse(
      localStorage.getItem(KEY) ?? "[]",
    ) as CalibrationDocument[];
    const data = Array.isArray(entries)
      ? entries.find((e) => e.fingerprint === fingerprint)
      : null;
    return data ? readCalibrationDocument(data, names) : null;
  } catch {
    return null;
  }
}
export function saveCalibration(document: CalibrationDocument) {
  const old = JSON.parse(
    localStorage.getItem(KEY) ?? "[]",
  ) as CalibrationDocument[];
  const entries = Array.isArray(old) ? old : [];
  localStorage.setItem(
    KEY,
    JSON.stringify(
      [
        document,
        ...entries.filter((e) => e.fingerprint !== document.fingerprint),
      ].slice(0, 30),
    ),
  );
}
