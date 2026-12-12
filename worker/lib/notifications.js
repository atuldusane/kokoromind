/**
 * Shared notification audit logger for Resend emails and WhatsApp Cloud API messages.
 */
export async function logNotification(
  env,
  { orderId = null, userId = null, channel, status, providerId = null, errorMessage = null }
) {
  try {
    await env.DB.prepare(
      `INSERT INTO notifications (id, order_id, user_id, channel, status, provider_id, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(crypto.randomUUID(), orderId, userId, channel, status, providerId, errorMessage)
      .run();
  } catch {
    // Notification audit failure must never block checkout fulfillment
  }
}
