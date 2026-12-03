const SERVICE_NAME = "GoogleChatProvider";
import type { Notification, NotificationMessage } from "@/domain/notifications/notification.type.js";
import { NotificationProvider } from "@/domain/notifications/providers/INotificationProvider.js";
import { getTestMessage, monitorDetailsUrl } from "@/domain/notifications/providers/utils.js";
import got from "got";

// Google Chat card v2 payload, limited to the widgets this provider sends.
// https://developers.google.com/workspace/chat/api/reference/rest/v1/cards
type GoogleChatDecoratedText = { decoratedText: { topLabel?: string; text: string; wrapText?: boolean } };
type GoogleChatTextParagraph = { textParagraph: { text: string } };
type GoogleChatButtonList = { buttonList: { buttons: { text: string; onClick: { openLink: { url: string } } }[] } };
type GoogleChatWidget = GoogleChatDecoratedText | GoogleChatTextParagraph | GoogleChatButtonList;
type GoogleChatSection = { header?: string; widgets: GoogleChatWidget[] };
type GoogleChatCard = { header: { title: string; subtitle?: string }; sections: GoogleChatSection[] };
type GoogleChatPayload = { text: string; cardsV2?: [{ cardId: string; card: GoogleChatCard }] };

const CARD_ID = "checkmate-notification";

const SEVERITY_COLORS: Record<NotificationMessage["severity"], string> = {
	critical: "#FF0000",
	warning: "#FFA500",
	success: "#00AA00",
	info: "#0000FF",
};

// Card text widgets render a subset of HTML, so user-controlled values are escaped.
const escapeHtml = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export class GoogleChatProvider extends NotificationProvider {
	protected readonly serviceName = SERVICE_NAME;

	async sendTestAlert(notification: Partial<Notification>): Promise<boolean> {
		if (!notification.address) {
			return false;
		}

		try {
			await got.post(notification.address, {
				json: { text: getTestMessage() } satisfies GoogleChatPayload,
				headers: {
					"Content-Type": "application/json; charset=UTF-8",
				},
				...this.gotRequestOptions(),
			});
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Google Chat test alert failed");
			return false;
		}
	}

	async sendMessage(notification: Notification, message: NotificationMessage): Promise<boolean> {
		if (!notification.address) {
			return false;
		}

		try {
			await got.post(notification.address, {
				json: this.buildPayload(message),
				headers: {
					"Content-Type": "application/json; charset=UTF-8",
				},
				...this.gotRequestOptions(),
			});
			this.logger.info("Google Chat notification sent");
			return true;
		} catch (error) {
			this.logger.warn({ err: error }, "Google Chat notification failed");
			return false;
		}
	}

	private buildPayload(message: NotificationMessage): GoogleChatPayload {
		const color = SEVERITY_COLORS[message.severity] ?? "#808080";
		const sections: GoogleChatSection[] = [
			{
				widgets: [
					{ textParagraph: { text: escapeHtml(message.content.summary) } },
					{ decoratedText: { topLabel: "Status", text: `<font color="${color}"><b>${escapeHtml(message.monitor.status)}</b></font>` } },
					{ decoratedText: { topLabel: "Type", text: escapeHtml(message.monitor.type) } },
					{ decoratedText: { topLabel: "URL", text: escapeHtml(message.monitor.url), wrapText: true } },
				],
			},
		];

		if (message.content.thresholds?.length) {
			sections.push({
				header: "Threshold breaches",
				widgets: message.content.thresholds.map((breach) => ({
					decoratedText: {
						topLabel: breach.metric.toUpperCase(),
						text: escapeHtml(`${breach.formattedValue} (threshold: ${breach.threshold}${breach.unit})`),
					},
				})),
			});
		}

		if (message.content.details?.length) {
			sections.push({
				header: "Details",
				widgets: [{ textParagraph: { text: message.content.details.map((detail) => `• ${escapeHtml(detail)}`).join("<br>") } }],
			});
		}

		const buttons: GoogleChatButtonList["buttonList"]["buttons"] = [];
		const monitorUrl = monitorDetailsUrl(message);
		if (monitorUrl) {
			buttons.push({ text: "Open monitor", onClick: { openLink: { url: monitorUrl } } });
		}
		const incidentLink = message.content.incident?.url.trim();
		if (incidentLink) {
			buttons.push({ text: "View incident", onClick: { openLink: { url: incidentLink } } });
		}

		sections.push({
			widgets: [
				{ textParagraph: { text: `<font color="#808080">Checkmate | ${new Date(message.content.timestamp).toUTCString()}</font>` } },
				...(buttons.length > 0 ? [{ buttonList: { buttons } }] : []),
			],
		});

		return {
			text: message.content.title,
			cardsV2: [
				{
					cardId: CARD_ID,
					card: {
						header: { title: message.content.title, subtitle: message.monitor.name },
						sections,
					},
				},
			],
		};
	}
}
