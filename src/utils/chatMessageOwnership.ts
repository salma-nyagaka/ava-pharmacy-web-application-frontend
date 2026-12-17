type SenderId = number | string | null | undefined

/** Compare account IDs first; names only support older messages without a sender ID. */
export function isOwnChatMessage(senderId: SenderId, currentUserId: SenderId, senderName?: string, currentUserName?: string): boolean {
  if (currentUserId == null || String(currentUserId).trim() === '') return false
  if (senderId !== undefined) {
    return senderId !== null && String(senderId).trim() !== '' && String(senderId) === String(currentUserId)
  }
  const name = senderName?.trim().toLocaleLowerCase()
  return Boolean(name && name === currentUserName?.trim().toLocaleLowerCase())
}
