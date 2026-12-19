export function validateVersion(senderIsMain: boolean, args: unknown[]) {
  if (!senderIsMain || args.length) throw new Error('Invalid version request')
}
