const MAX_PRESCRIPTION_FILES = 5
const MAX_FILE_SIZE = 5 * 1024 * 1024
const ALLOWED_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png']

export function mergePrescriptionFiles(current: File[], incoming: File[], existingCount = 0): File[] {
  if (incoming.some((file) => !ALLOWED_FILE_TYPES.includes(file.type))) {
    throw new Error('Unsupported file type. Please upload PDF, JPG, or PNG files.')
  }
  if (incoming.some((file) => file.size > MAX_FILE_SIZE)) {
    throw new Error('Each prescription file must be 5 MB or smaller.')
  }
  const merged = [...current]
  for (const file of incoming) {
    if (!merged.some((selected) => selected.name === file.name && selected.size === file.size && selected.lastModified === file.lastModified && selected.type === file.type)) {
      merged.push(file)
    }
  }
  if (existingCount + merged.length > MAX_PRESCRIPTION_FILES) {
    throw new Error('You can keep up to 5 files per prescription, including existing uploads.')
  }
  return merged
}
