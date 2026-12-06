/**
 * PR-5: what kind of network a visit comes from, so analytics can keep bots and
 * automated browsers in cloud data centres apart from people (docs/analytics.md).
 *
 * The answer comes from the network's autonomous system number (ASN), which
 * Cloudflare attaches to every request. Only the class is returned: never the
 * address, the ASN or the network's name, and nothing is logged or stored.
 *
 * The list names cloud and hosting providers by ASN only, not by name, on
 * purpose: Apple's iCloud Private Relay and Cloudflare WARP carry real people
 * through Akamai (36183), Cloudflare (13335) and Fastly (54113), so those count
 * as "consumer".
 */

import { json } from "./http";

export type NetworkClass = "datacenter" | "consumer";

export const DATACENTER_ASNS: ReadonlySet<number> = new Set([
  16509, 14618, // Amazon (AWS)
  15169, 19527, 396982, // Google (Google Cloud, Googlebot)
  8075, // Microsoft (Azure, including GitHub Actions runners)
  14061, // DigitalOcean
  63949, // Akamai Connected Cloud (Linode)
  16276, // OVH
  24940, 213230, // Hetzner
  31898, // Oracle Cloud
  45102, 37963, // Alibaba Cloud
  132203, 45090, // Tencent Cloud
  136907, // Huawei Cloud
  20473, // Vultr (Choopa)
  12876, // Scaleway
  51167, // Contabo
  60781, 16265, 28753, // Leaseweb
  9009, // M247
  60068, // DataCamp (CDN77)
  8560, // IONOS
  47583, // Hostinger
  40676, // Psychz Networks
  8100, // QuadraNet
  36352, // ColoCrossing
  21859, // Zenlayer
  199524, // G-Core Labs
]);

/** The class of the network a request came from. Without an ASN (tests, local runs): "consumer". */
export const classifyNetwork = (cf: unknown): NetworkClass => {
  const asn = (cf as { asn?: unknown } | null | undefined)?.asn;
  return typeof asn === "number" && DATACENTER_ASNS.has(asn) ? "datacenter" : "consumer";
};

/** GET /v1/visitor: `{ "network": "datacenter" | "consumer" }`, never cached. */
export const getVisitor = (request: Request): Response => json({ network: classifyNetwork(request.cf) });
