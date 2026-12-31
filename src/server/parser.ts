import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { decode as decodeEntities } from 'he'
import type { Article, Feed } from '../core/types'

/**
 * Feed parser for RSS 2.0 and Atom.
 *
 * The XML is parsed in document order (`preserveOrder`) so mixed content such
 * as `Hello <b>big</b> world` keeps its word order when it is turned into
 * plain text. Everything returned from this module is plain text / plain data;
 * markup in titles and descriptions is stripped, never passed through.
 */

type OrderedNode = Record<string, unknown>

const TEXT = '#text'
const CDATA = '#cdata'
const ATTRS = ':@'
const ATTR_PREFIX = '@_'

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: ATTR_PREFIX,
  attributesGroupName: ATTRS,
  textNodeName: TEXT,
  cdataPropName: CDATA,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  ignoreDeclaration: true,
  ignorePiTags: true,
  allowBooleanAttributes: false,
})

/** DTDs (and therefore entity expansion bombs) are never accepted. */
const DTD_PATTERN = /<!\s*(?:DOCTYPE|ENTITY)\b/i

// ---------------------------------------------------------------------------
// Ordered-node helpers
// ---------------------------------------------------------------------------

function hasOwn(node: OrderedNode, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(node, key)
}

/** Returns the element name for an element node, or undefined for text/CDATA. */
function tagOf(node: OrderedNode): string | undefined {
  for (const key of Object.keys(node)) {
    if (key !== TEXT && key !== CDATA && key !== ATTRS) return key
  }
  return undefined
}

function childrenOf(node: OrderedNode): OrderedNode[] {
  const tag = tagOf(node)
  if (tag === undefined) return []
  const value = node[tag]
  return Array.isArray(value) ? (value as OrderedNode[]) : []
}

function attrsOf(node: OrderedNode): Record<string, unknown> {
  const value = node[ATTRS]
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function attrString(attrs: Record<string, unknown>, name: string): string | undefined {
  const value = attrs[name]
  if (value === undefined || value === null) return undefined
  return String(value)
}

function localName(name: string): string {
  const colon = name.lastIndexOf(':')
  return colon >= 0 ? name.slice(colon + 1) : name
}

function normalizeName(name: string): string {
  return localName(name)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** All direct child elements whose (full) tag name matches one of `names`. */
function findNodes(children: OrderedNode[], names: string[]): OrderedNode[] {
  const wanted = new Set(names.map((name) => name.toLowerCase()))
  return children.filter((node) => {
    const tag = tagOf(node)
    return tag !== undefined && wanted.has(tag.toLowerCase())
  })
}

/** Concatenates the raw text/CDATA of a subtree, in document order. */
function rawText(nodes: OrderedNode[]): string {
  let out = ''
  for (const node of nodes) {
    if (hasOwn(node, TEXT)) {
      out += String(node[TEXT] ?? '')
      continue
    }
    if (hasOwn(node, CDATA)) {
      const cdata = node[CDATA]
      out += Array.isArray(cdata) ? rawText(cdata as OrderedNode[]) : String(cdata ?? '')
      continue
    }
    out += rawText(childrenOf(node))
  }
  return out
}

/**
 * Serialises a subtree back to markup-like text, preserving the order of text
 * and inline elements. The result is immediately run through `toPlainText`,
 * which strips the tags again.
 */
function htmlLike(nodes: OrderedNode[]): string {
  let out = ''
  for (const node of nodes) {
    if (hasOwn(node, TEXT)) {
      out += String(node[TEXT] ?? '')
      continue
    }
    if (hasOwn(node, CDATA)) {
      const cdata = node[CDATA]
      out += Array.isArray(cdata) ? htmlLike(cdata as OrderedNode[]) : String(cdata ?? '')
      continue
    }
    const tag = tagOf(node)
    if (tag === undefined) continue
    out += `<${tag}>${htmlLike(childrenOf(node))}</${tag}>`
  }
  return out
}

// ---------------------------------------------------------------------------
// Plain-text conversion
// ---------------------------------------------------------------------------

const BLOCK_TAGS =
  'address|article|aside|blockquote|br|caption|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul'
const BLOCK_TAG_PATTERN = new RegExp(`<\\/?(?:${BLOCK_TAGS})\\b[^>]*>`, 'gi')

function safeDecode(text: string, isAttributeValue = false): string {
  try {
    return decodeEntities(text, { isAttributeValue })
  } catch {
    return text
  }
}

/** Removes comments, script/style blocks and all tags from a markup string. */
function stripHtml(input: string): string {
  return input
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|noscript|template|iframe|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style)\b[^>]*>[\s\S]*$/gi, ' ')
    .replace(/<\?[\s\S]*?\?>/g, ' ')
    .replace(/<![^>]*>/g, ' ')
    .replace(BLOCK_TAG_PATTERN, ' ')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
}

/**
 * Turns HTML/CDATA/entity-encoded markup into safe, decoded plain text.
 * Tags, entities and nested encodings are peeled off until the text settles.
 */
function toPlainText(markup: string): string {
  let text = markup
  for (let pass = 0; pass < 5; pass += 1) {
    const next = safeDecode(stripHtml(text))
    if (next === text) break
    text = next
  }
  text = stripHtml(text)
  return text.replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

/**
 * Validates a raw link and returns its normalised href. Only absolute
 * http(s) URLs are allowed; javascript:, data:, ftp:, relative links etc.
 * return undefined.
 */
function toSafeUrl(raw: string): string | undefined {
  const decoded = safeDecode(raw, true).trim()
  if (!decoded) return undefined
  // Browsers strip ASCII tab/newline inside URLs before parsing; so do we,
  // so "java\nscript:" cannot sneak through as something else.
  const cleaned = decoded.replace(/[\t\n\r]+/g, '')
  try {
    const url = new URL(cleaned)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return url.href
  } catch {
    return undefined
  }
}

/**
 * Picks the article link. Atom-style <link href="..."> nodes are supported for
 * both feed formats; rel="self"/"enclosure"/etc. are ignored. If any link
 * candidate exists but none is a safe http(s) URL, the item is rejected.
 * <guid>/<id> is only used as a fallback when the item has no link at all.
 */
function resolveUrl(children: OrderedNode[]): string | undefined {
  const candidates: string[] = []

  for (const link of findNodes(children, ['link'])) {
    const attrs = attrsOf(link)
    const rel = attrString(attrs, `${ATTR_PREFIX}rel`)?.trim().toLowerCase()
    if (rel && rel !== 'alternate') continue
    const href = attrString(attrs, `${ATTR_PREFIX}href`)
    const raw = href !== undefined && href.trim() !== '' ? href : rawText(childrenOf(link))
    const candidate = raw.trim()
    if (candidate) candidates.push(candidate)
  }

  if (candidates.length > 0) {
    for (const candidate of candidates) {
      const url = toSafeUrl(candidate)
      if (url) return url
    }
    return undefined
  }

  for (const node of findNodes(children, ['guid', 'id'])) {
    const attrs = attrsOf(node)
    const isPermaLink = attrString(attrs, `${ATTR_PREFIX}isPermaLink`)?.trim().toLowerCase()
    if (isPermaLink === 'false') continue
    const url = toSafeUrl(rawText(childrenOf(node)))
    if (url) return url
  }

  return undefined
}

// ---------------------------------------------------------------------------
// Article fields
// ---------------------------------------------------------------------------

function resolveTitle(children: OrderedNode[]): string {
  const node = findNodes(children, ['title'])[0]
  if (!node) return ''
  return toPlainText(htmlLike(childrenOf(node)))
}

function resolveDescription(children: OrderedNode[]): string {
  for (const name of ['description', 'summary', 'content:encoded', 'content']) {
    for (const node of findNodes(children, [name])) {
      const text = toPlainText(htmlLike(childrenOf(node)))
      if (text) return text
    }
  }
  return ''
}

function resolveCategory(children: OrderedNode[]): string {
  const labels = findNodes(children, ['category']).map((node) => {
    const attrs = attrsOf(node)
    const raw =
      attrString(attrs, '@_term')?.trim() ||
      attrString(attrs, '@_label')?.trim() ||
      htmlLike(childrenOf(node))
    return toPlainText(raw)
  })
  return [...new Set(labels.filter(Boolean))].join(', ')
}

/** First valid date among pubDate, dc:date, published and updated. */
function resolvePublished(children: OrderedNode[]): number | undefined {
  for (const name of ['pubDate', 'dc:date', 'published', 'updated']) {
    for (const node of findNodes(children, [name])) {
      const raw = rawText(childrenOf(node)).trim()
      if (!raw) continue
      const timestamp = Date.parse(raw)
      if (Number.isFinite(timestamp)) return timestamp
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Paywall detection
// ---------------------------------------------------------------------------

/**
 * Explicit, flag-like tags (or attributes) whose presence means the article
 * is for subscribers. Names are compared after lower-casing and stripping
 * namespace prefixes and punctuation, so `subscriber-only`, `subscriberOnly`
 * and `adressa:subscriber` all match.
 */
const PAYWALL_FLAG_NAMES = new Set([
  'paywall',
  'paywalled',
  'ispaywall',
  'ispaywalled',
  'haspaywall',
  'articlepaywall',
  'subscriber',
  'subscribers',
  'subscriberonly',
  'subscribersonly',
  'subscribercontent',
  'subscriberscontent',
  'subscriberarticle',
  'subscriberexclusive',
  'onlysubscribers',
  'onlysubscriber',
  'forsubscribers',
  'requiressubscription',
  'subscriptionrequired',
  'issubscriber',
  'issubscriberonly',
  'issubscribercontent',
  'subscriberaccess',
  'premium',
  'ispremium',
  'premiumcontent',
  'ispremiumcontent',
  'premiumarticle',
  'premiumonly',
  'plus',
  'isplus',
  'pluscontent',
  'plusarticle',
  'pluss',
  'ispluss',
  'plusscontent',
  'plussarticle',
  'paid',
  'ispaid',
  'paidcontent',
  'ispaidcontent',
  'paidarticle',
  'memberonly',
  'membersonly',
  'membercontent',
  'locked',
  'islocked',
])

/** Values that explicitly switch a paywall flag off. */
const FALSE_FLAG_VALUES = new Set([
  'false',
  '0',
  'no',
  'nei',
  'off',
  'free',
  'open',
  'public',
  'none',
  'null',
  'undefined',
])

const ACCESS_NAMES = new Set(['access', 'accesstype', 'accesslevel', 'contentaccess'])
const PAID_ACCESS_WORDS = [
  'subscrib',
  'paid',
  'premium',
  'plus',
  'pluss',
  'member',
  'restrict',
  'locked',
  'exclusive',
  'paywall',
]

/** A flag tag counts as "on" unless it says otherwise; `<paywall/>` is on. */
function flagIsOn(raw: string): boolean {
  const value = raw.trim().toLowerCase()
  if (value === '') return true
  return !FALSE_FLAG_VALUES.has(value)
}

/** For `isAccessibleForFree`: only an explicit "false" means paywalled. */
function flagIsOff(raw: string): boolean {
  const value = raw.trim().toLowerCase()
  return value === 'false' || value === '0' || value === 'no' || value === 'nei' || value === 'off'
}

function hasPaywallMarker(nodes: OrderedNode[]): boolean {
  for (const node of nodes) {
    const tag = tagOf(node)
    if (tag === undefined) continue
    const name = normalizeName(tag)
    const kids = childrenOf(node)
    const value = rawText(kids).trim().toLowerCase()

    if (PAYWALL_FLAG_NAMES.has(name) && flagIsOn(value)) return true
    if (name === 'isaccessibleforfree' && flagIsOff(value)) return true
    if (ACCESS_NAMES.has(name) && PAID_ACCESS_WORDS.some((word) => value.includes(word))) return true

    // Attribute form, e.g. <item paywall="true"> or <access type="subscriber">.
    for (const [key, attrValue] of Object.entries(attrsOf(node))) {
      const attrName = normalizeName(key)
      const attrText = String(attrValue ?? '')
        .trim()
        .toLowerCase()
      if (PAYWALL_FLAG_NAMES.has(attrName) && flagIsOn(attrText)) return true
      if (attrName === 'isaccessibleforfree' && flagIsOff(attrText)) return true
      if (ACCESS_NAMES.has(attrName) && PAID_ACCESS_WORDS.some((word) => attrText.includes(word))) {
        return true
      }
    }

    if (hasPaywallMarker(kids)) return true
  }
  return false
}

/** Adressa's subscriber section lives under /pluss/ on adressa.no. */
function isAdressaPlusUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase()
  if (host !== 'adressa.no' && !host.endsWith('.adressa.no')) return false
  return url.pathname
    .toLowerCase()
    .split('/')
    .some((segment) => segment === 'pluss')
}

// ---------------------------------------------------------------------------
// Images (enclosure, Media RSS and Atom enclosure links)
// ---------------------------------------------------------------------------

const IMAGE_URL_PATTERN = /\.(?:jpe?g|png|gif|webp|avif|bmp)(?:$|[?#])/i

function looksLikeImageUrl(url: string): boolean {
  try {
    return IMAGE_URL_PATTERN.test(new URL(url).pathname)
  } catch {
    return false
  }
}

function isImageMime(type: string | undefined): boolean | undefined {
  if (type === undefined || type.trim() === '') return undefined
  return type.trim().toLowerCase().startsWith('image/')
}

function cleanImageCaption(raw: string): string | undefined {
  const text = toPlainText(raw).replace(/\s+/g, ' ').trim()
  if (!text) return undefined
  if (text.length <= 180) return text
  return text.slice(0, 179).replace(/\s+\S*$/, '').replace(/[,;:–—-]+$/, '') + '…'
}

/** Direct children whose local tag name matches one of `names` (e.g. media:title). */
function findMediaChildren(children: OrderedNode[], names: string[]): OrderedNode[] {
  const wanted = new Set(names.map((name) => name.toLowerCase()))
  return children.filter((node) => {
    const tag = tagOf(node)
    return tag !== undefined && wanted.has(localName(tag).toLowerCase())
  })
}

/**
 * Media RSS nodes by local tag name (e.g. "content" for <media:content>),
 * including those wrapped in <media:group>. The namespace prefix is ignored.
 */
function findMediaNodes(children: OrderedNode[], wanted: string): OrderedNode[] {
  const found: OrderedNode[] = []
  for (const node of children) {
    const tag = tagOf(node)
    if (tag === undefined) continue
    const name = localName(tag).toLowerCase()
    if (name === wanted) found.push(node)
    else if (name === 'group') found.push(...findMediaNodes(childrenOf(node), wanted))
  }
  return found
}

function mediaCaption(node: OrderedNode): string | undefined {
  const kids = childrenOf(node)
  for (const name of ['title', 'description', 'credit']) {
    for (const child of findMediaChildren(kids, [name])) {
      const text = cleanImageCaption(htmlLike(childrenOf(child)))
      if (text) return text
    }
  }
  return undefined
}

function mediaContentImage(node: OrderedNode): string | undefined {
  const attrs = attrsOf(node)
  const raw = attrString(attrs, `${ATTR_PREFIX}url`)
  if (!raw) return undefined
  const type = attrString(attrs, `${ATTR_PREFIX}type`)
  const medium = attrString(attrs, `${ATTR_PREFIX}medium`)?.trim().toLowerCase()
  const url = toSafeUrl(raw)
  if (!url) return undefined
  if (medium && medium !== 'image') return undefined
  const imageType = isImageMime(type)
  if (imageType === false) return undefined
  if (!medium && imageType !== true && !looksLikeImageUrl(url) && !IMAGE_URL_PATTERN.test(raw.trim())) {
    return undefined
  }
  return url
}

function mediaThumbnailImage(node: OrderedNode): string | undefined {
  const attrs = attrsOf(node)
  const raw = attrString(attrs, `${ATTR_PREFIX}url`)
  return raw ? toSafeUrl(raw) : undefined
}

function resolveImage(children: OrderedNode[]): { image?: string; imageCaption?: string } {
  // <media:content> entries and thumbnails, including captions.
  const mediaEntries: { url: string; caption?: string }[] = []
  for (const node of findMediaNodes(children, 'content')) {
    const url = mediaContentImage(node)
    const caption = mediaCaption(node)
    if (url) mediaEntries.push({ url, ...(caption ? { caption } : {}) })
  }
  const thumbnails = findMediaNodes(children, 'thumbnail')
    .map(mediaThumbnailImage)
    .filter((url): url is string => Boolean(url))

  let image: string | undefined

  // 1) RSS <enclosure> with an image MIME type, or an image-looking URL without a type.
  for (const node of findNodes(children, ['enclosure'])) {
    const attrs = attrsOf(node)
    const raw = attrString(attrs, `${ATTR_PREFIX}url`)
    if (!raw) continue
    const type = attrString(attrs, `${ATTR_PREFIX}type`)
    const imageType = isImageMime(type)
    if (imageType === false) continue
    const url = toSafeUrl(raw)
    if (!url) continue
    if (imageType !== true && !looksLikeImageUrl(url) && !IMAGE_URL_PATTERN.test(raw.trim())) continue
    image = url
    break
  }

  // 2) Atom-style <link rel="enclosure" type="image/...">.
  if (!image) {
    for (const link of findNodes(children, ['link'])) {
      const attrs = attrsOf(link)
      const rel = attrString(attrs, `${ATTR_PREFIX}rel`)?.trim().toLowerCase()
      if (rel !== 'enclosure' && rel !== 'image') continue
      const raw = attrString(attrs, `${ATTR_PREFIX}href`)
      if (!raw) continue
      const type = attrString(attrs, `${ATTR_PREFIX}type`)
      const imageType = isImageMime(type)
      if (imageType === false) continue
      const url = toSafeUrl(raw)
      if (!url) continue
      if (imageType !== true && !looksLikeImageUrl(url) && !IMAGE_URL_PATTERN.test(raw.trim())) continue
      image = url
      break
    }
  }

  // 3) <media:content> marked as image, then <media:thumbnail>.
  if (!image) image = mediaEntries[0]?.url
  if (!image) image = thumbnails[0]
  if (!image) return {}

  const caption =
    mediaEntries.find((entry) => entry.url === image && entry.caption)?.caption ??
    mediaEntries.find((entry) => entry.caption)?.caption
  return caption ? { image, imageCaption: caption } : { image }
}

// ---------------------------------------------------------------------------
// Item collection
// ---------------------------------------------------------------------------

function parseItem(item: OrderedNode, feed: Feed): Article | undefined {
  const children = childrenOf(item)

  const title = resolveTitle(children)
  if (!title) return undefined

  const url = resolveUrl(children)
  if (!url) return undefined

  const published = resolvePublished(children)
  if (published === undefined) return undefined

  const parsedUrl = new URL(url)

  return {
    title,
    description: resolveDescription(children),
    url,
    published,
    source: feed.name,
    feedId: feed.id,
    local: feed.local,
    category: resolveCategory(children),
    paywall: isAdressaPlusUrl(parsedUrl) || hasPaywallMarker([item]),
    ...resolveImage(children),
  }
}

function collectArticles(items: OrderedNode[], feed: Feed): Article[] {
  const articles: Article[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const article = parseItem(item, feed)
    if (!article || seen.has(article.url)) continue
    seen.add(article.url)
    articles.push(article)
  }
  return articles
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Parses an RSS 2.0 or Atom document into articles.
 *
 * Items are skipped when they have an empty title, a missing/invalid date, or
 * a missing or non-http(s) link. Duplicate links are returned only once.
 * Throws for DTDs, malformed XML and XML that is not an RSS/Atom feed.
 */
export function parseFeed(xml: string, feed: Feed): Article[] {
  if (typeof xml !== 'string') throw new TypeError('parseFeed expects an XML string')

  const source = xml.replace(/^\uFEFF/, '').trim()
  if (!source) throw new Error('Invalid XML: empty document')
  if (DTD_PATTERN.test(source)) {
    throw new Error('Unsafe feed XML: DTD and ENTITY declarations are not allowed')
  }

  const validation = XMLValidator.validate(source, { allowBooleanAttributes: false })
  if (validation !== true) {
    throw new Error(
      `Invalid XML: ${validation.err.msg} (line ${validation.err.line}, column ${validation.err.col})`,
    )
  }

  let parsed: unknown
  try {
    parsed = parser.parse(source)
  } catch (error) {
    throw new Error(`Invalid XML: ${error instanceof Error ? error.message : String(error)}`)
  }

  if (!Array.isArray(parsed)) throw new Error('Invalid XML: unexpected document structure')

  // fast-xml-parser tolerates several top-level elements; a feed must have one.
  const roots = (parsed as OrderedNode[]).filter((node) => tagOf(node) !== undefined)
  if (roots.length !== 1) {
    throw new Error('Invalid feed XML: expected exactly one root element')
  }

  const root = roots[0]
  const rootTag = tagOf(root) as string
  const rootName = localName(rootTag).toLowerCase()
  const rootChildren = childrenOf(root)

  if (rootName === 'rss') {
    const channels = findNodes(rootChildren, ['channel'])
    if (channels.length === 0) throw new Error('Invalid RSS feed: missing <channel> element')
    const items: OrderedNode[] = []
    for (const channel of channels) {
      items.push(...findNodes(childrenOf(channel), ['item']))
    }
    return collectArticles(items, feed)
  }

  if (rootName === 'feed') {
    return collectArticles(findNodes(rootChildren, ['entry']), feed)
  }

  throw new Error(`Unsupported feed XML: expected RSS 2.0 (<rss>) or Atom (<feed>), got <${rootTag}>`)
}
