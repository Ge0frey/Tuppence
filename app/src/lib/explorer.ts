import { config } from "../config";

export const txUrl = (hash: string) => `${config.explorerUrl}/tx/${hash}`;
export const contractUrl = (id: string) => `${config.explorerUrl}/contract/${id}`;
export const accountUrl = (id: string) => `${config.explorerUrl}/account/${id}`;

/** CDTP…4XQK: first four and last four characters. */
export const shortId = (id: string) => (id.length > 12 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id);
