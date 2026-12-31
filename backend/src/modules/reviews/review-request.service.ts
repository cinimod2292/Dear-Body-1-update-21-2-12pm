import { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { resolveTemplateByKey } from "../email-templates/email-template.service.js";
import { sendEmail } from "../notifications/notification.service.js";
import { buildReviewLinksMarkup, escapeHtml, REVIEW_REQUEST_TEMPLATE_KEY, reviewRequestWindow } from "./review-request.js";

export const REVIEW_REQUEST_EVENT = "REVIEW_REQUEST_SENT";

/**
 * Emails customers a few days after delivery asking them to review what they bought.
 * One email per order. Disable the "Review Request" email template to switch this off.
 */
export async function processReviewRequests(now = new Date()): Promise<{ sent: number }> {
  const siteUrl = env.STOREFRONT_URL;
  if (!siteUrl) return { sent: 0 };

  const setting = await prisma.emailTemplate.findUnique({
    where: { key: REVIEW_REQUEST_TEMPLATE_KEY },
    select: { isEnabled: true },
  });
  if (setting && !setting.isEnabled) return { sent: 0 };

  const orders = await prisma.order.findMany({
    where: {
      status: "DELIVERED",
      paymentStatus: "PAID",
      deliveredAt: reviewRequestWindow(now),
      refundedAt: null,
      cancelledAt: null,
      fulfillmentStatus: { not: "RETURNED" },
      events: { none: { eventType: REVIEW_REQUEST_EVENT } },
    },
    orderBy: { deliveredAt: "asc" },
    take: 50,
    select: {
      id: true,
      orderNumber: true,
      customerId: true,
      guestEmail: true,
      customer: { select: { email: true, firstName: true, status: true } },
      items: { select: { productId: true } },
    },
  });

  let sent = 0;
  for (const order of orders) {
    try {
      const to = order.customer?.email ?? order.guestEmail;
      if (!to || order.customer?.status === "BLOCKED") continue;

      const productIds = [...new Set(order.items.map((item) => item.productId).filter((id): id is string => Boolean(id)))];
      const products = await prisma.product.findMany({
        where: {
          id: { in: productIds },
          status: "ACTIVE",
          visibility: "PUBLIC",
          ...(order.customerId ? { reviews: { none: { customerId: order.customerId } } } : {}),
        },
        orderBy: { name: "asc" },
        select: { name: true, slug: true },
      });
      if (!products.length) continue;

      const template = await resolveTemplateByKey(REVIEW_REQUEST_TEMPLATE_KEY, {
        firstName: escapeHtml(order.customer?.firstName || "there"),
        orderNumber: order.orderNumber,
        reviewLinks: buildReviewLinksMarkup(siteUrl, products),
        siteUrl,
      });

      // Claim the order before sending. The fixed id makes a second claim fail,
      // so overlapping instances during a deploy can't email a customer twice.
      try {
        await prisma.orderEvent.create({
          data: { id: `review-request-${order.id}`, orderId: order.id, eventType: REVIEW_REQUEST_EVENT, nextValue: String(products.length) },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }

      await sendEmail({
        to,
        subject: template.subject,
        html: template.htmlBody,
        meta: { templateKey: template.key, orderId: order.id },
      });
      sent++;
    } catch (err) {
      // Template switched off between the check above and this order.
      if (err instanceof AppError && err.statusCode === 404) return { sent };
      console.error(`[reviews] review request failed for order ${order.orderNumber}:`, err);
    }
  }

  return { sent };
}
