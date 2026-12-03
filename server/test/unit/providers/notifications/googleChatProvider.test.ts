import { describe, expect, it, jest } from "@jest/globals";
import type { NotificationSeverity } from "../../../../src/domain/notifications/notification.type.ts";
import { createMockLogger } from "../../../helpers/createMockLogger.ts";
import { makeMessage, makeMessageWithIncident, makeMessageWithThresholds, makeNotification } from "../../../helpers/notificationMessage.ts";
import { testNotificationProviderContract } from "../../../helpers/notificationProviderContract.ts";

const mockGotPost = jest.fn().mockResolvedValue({});
jest.unstable_mockModule("got", () => ({ default: { post: mockGotPost } }));

const { GoogleChatProvider } = await import("../../../../src/domain/notifications/providers/googleChat.ts");

const WEBHOOK = "https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k&token=t";

const createProvider = () => {
	const logger = createMockLogger();
	const provider = new GoogleChatProvider(logger as any);
	return { provider, logger };
};

const sentPayload = () => mockGotPost.mock.calls[0][1].json;
const sentCard = () => sentPayload().cardsV2[0].card;
const allWidgets = () => sentCard().sections.flatMap((section: { widgets: unknown[] }) => section.widgets);
const buttons = () => allWidgets().find((w: Record<string, unknown>) => "buttonList" in w)?.buttonList.buttons ?? [];

testNotificationProviderContract("GoogleChatProvider", {
	create: () => {
		mockGotPost.mockResolvedValue({});
		return createProvider().provider;
	},
	makeNotification: () => makeNotification({ type: "google_chat", address: WEBHOOK }),
});

describe("GoogleChatProvider", () => {
	beforeEach(() => mockGotPost.mockReset().mockResolvedValue({}));

	describe("sendTestAlert", () => {
		it("posts a plain text test message to the webhook", async () => {
			const { provider } = createProvider();

			const result = await provider.sendTestAlert(makeNotification({ type: "google_chat", address: WEBHOOK }));

			expect(result).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(
				WEBHOOK,
				expect.objectContaining({
					json: { text: "This is a test notification from Checkmate" },
					timeout: { request: 30000 },
					retry: { limit: 0 },
				})
			);
		});

		it("returns false without posting when the webhook URL is missing", async () => {
			const { provider } = createProvider();

			const result = await provider.sendTestAlert(makeNotification({ type: "google_chat", address: "" }));

			expect(result).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false and logs when delivery fails", async () => {
			mockGotPost.mockRejectedValue(new Error("network failure"));
			const { provider, logger } = createProvider();

			const result = await provider.sendTestAlert(makeNotification({ type: "google_chat", address: WEBHOOK }));

			expect(result).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("network failure") }, "Google Chat test alert failed");
			expect(logger.child).toHaveBeenCalledWith({ service: "GoogleChatProvider" });
		});
	});

	describe("sendMessage", () => {
		it("posts a card with the monitor details", async () => {
			const { provider } = createProvider();

			const result = await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage());

			expect(result).toBe(true);
			expect(mockGotPost).toHaveBeenCalledWith(WEBHOOK, expect.objectContaining({ timeout: { request: 30000 }, retry: { limit: 0 } }));
			expect(sentPayload().text).toBe("Monitor Down: Test Monitor");
			expect(sentPayload().cardsV2[0].cardId).toBe("checkmate-notification");
			expect(sentCard().header).toEqual({ title: "Monitor Down: Test Monitor", subtitle: "Test Monitor" });
			expect(sentCard().sections[0].widgets).toEqual([
				{ textParagraph: { text: "Monitor &quot;Test Monitor&quot; is currently down." } },
				{ decoratedText: { topLabel: "Status", text: '<font color="#FF0000"><b>down</b></font>' } },
				{ decoratedText: { topLabel: "Type", text: "http" } },
				{ decoratedText: { topLabel: "URL", text: "https://example.com", wrapText: true } },
			]);
			expect(sentCard().sections[1]).toEqual({
				header: "Details",
				widgets: [{ textParagraph: { text: "• URL: https://example.com<br>• Status: Down" } }],
			});
		});

		it("links to the monitor page", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage());

			expect(buttons()).toEqual([{ text: "Open monitor", onClick: { openLink: { url: "https://app.example.com/uptime/mon-1" } } }]);
		});

		it("adds an incident button when the message has an incident", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessageWithIncident());

			expect(buttons()).toContainEqual({ text: "View incident", onClick: { openLink: { url: "https://app.example.com/incidents/inc-1" } } });
		});

		it.each([["Host not defined"], [""], ["   "]])("omits the buttons when clientHost is %j and there is no incident", async (clientHost) => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage({ clientHost }));

			expect(buttons()).toEqual([]);
		});

		it("lists threshold breaches in their own section", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessageWithThresholds());

			expect(sentCard().sections[1]).toEqual({
				header: "Threshold breaches",
				widgets: [
					{ decoratedText: { topLabel: "CPU", text: "90.0% (threshold: 80%)" } },
					{ decoratedText: { topLabel: "MEMORY", text: "85.0% (threshold: 70%)" } },
				],
			});
		});

		it.each([
			["critical", "#FF0000"],
			["warning", "#FFA500"],
			["success", "#00AA00"],
			["info", "#0000FF"],
			["unknown", "#808080"],
		])("colours the status for %s severity with %s", async (severity, color) => {
			const { provider } = createProvider();

			await provider.sendMessage(
				makeNotification({ type: "google_chat", address: WEBHOOK }),
				makeMessage({ severity: severity as NotificationSeverity })
			);

			expect(sentCard().sections[0].widgets[1].decoratedText.text).toContain(`color="${color}"`);
		});

		it("escapes HTML in monitor values", async () => {
			const { provider } = createProvider();

			await provider.sendMessage(
				makeNotification({ type: "google_chat", address: WEBHOOK }),
				makeMessage({ monitor: { id: "mon-1", name: "<b>x</b>", url: "https://e.com/?a=1&b=<2>", type: "http", status: "down" } })
			);

			expect(sentCard().sections[0].widgets[3].decoratedText.text).toBe("https://e.com/?a=1&amp;b=&lt;2&gt;");
		});

		it("returns false without posting when the webhook URL is missing", async () => {
			const { provider } = createProvider();

			const result = await provider.sendMessage(makeNotification({ type: "google_chat", address: "" }), makeMessage());

			expect(result).toBe(false);
			expect(mockGotPost).not.toHaveBeenCalled();
		});

		it("returns false and logs when delivery fails", async () => {
			mockGotPost.mockRejectedValue(new Error("network failure"));
			const { provider, logger } = createProvider();

			const result = await provider.sendMessage(makeNotification({ type: "google_chat", address: WEBHOOK }), makeMessage());

			expect(result).toBe(false);
			expect(logger.warn).toHaveBeenCalledWith({ err: new Error("network failure") }, "Google Chat notification failed");
		});
	});
});
