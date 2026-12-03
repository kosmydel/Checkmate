import { IEmailService } from "@/service/emailService.js";
import { getMonitorPath, MonitorTypes, type MonitorType } from "@/domain/monitors/monitor.type.js";
import type { NotificationMessage } from "@/domain/notifications/notification.type.js";

// Stands in for settings.clientHost when it is unset; providers that build links check for it and omit the link.
export const CLIENT_HOST_FALLBACK = "Host not defined";

export const incidentUrl = (message: NotificationMessage): string => `${message.clientHost}/incidents/${message.monitor.id}`;

// Link to the monitor's details page, or undefined when clientHost is unset or the monitor type has no details page.
export const monitorDetailsUrl = (message: NotificationMessage): string | undefined => {
	const clientHost = message.clientHost?.trim();
	if (!clientHost || clientHost === CLIENT_HOST_FALLBACK) {
		return undefined;
	}

	const type = message.monitor.type;
	if (!MonitorTypes.some((t) => t === type)) {
		return undefined;
	}

	return `${clientHost}/${getMonitorPath(type as MonitorType)}/${message.monitor.id}`;
};

export const buildTestEmail = async (emailService: IEmailService) => {
	const context = { testName: "Monitoring System" };
	const html = await emailService.buildEmail("testEmailTemplate", context);
	return html;
};

export const getTestMessage = () => {
	return "This is a test notification from Checkmate";
};
