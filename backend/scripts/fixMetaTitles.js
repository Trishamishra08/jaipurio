/**
 * Fixes hard-cut meta titles and meta descriptions with leaked markup.
 * DRY RUN BY DEFAULT: it only prints what it would change.
 *
 *   node scripts/fixMetaTitles.js                 # dry run, CSV on stdout
 *   node scripts/fixMetaTitles.js --apply         # write the changes
 *   node scripts/fixMetaTitles.js --only=product  # product | category | blog | page | city_page
 *
 * Titles: recomputed when the stored metaTitle is 61+ characters, equals the name cut at 70, or has
 * markup. Rebuilt from the name's own `|` segments (utils/seoTitle.js), 50-60 characters, never cut
 * mid-word, unique. A title that is already 50-60 and clean is left alone.
 * Descriptions: when they hold markup/class junk, the clean seoDescription is used if there is one,
 * otherwise the existing text is cleaned and trimmed at a word to 160.
 *
 * It writes only seo.general.metaTitle / seo.general.metaDescription and the matching flat
 * seoTitle / seoDescription. Slugs, names, prices and stock are never touched.
 * Back up first:  node scripts/backupMongo.js   Run once after deploy, dry run first.
 */
const { smartTitle, cleanDescription, hasMarkupJunk } = require('../utils/seoTitle');

const KINDS = {
  product: { model: () => require('../models/productModel'), name: (d) => d.name || d.title },
  category: { model: () => require('../models/categoryModel'), name: (d) => d.title || d.name },
  blog: { model: () => require('../models/blogModel'), name: (d) => d.name || d.title },
  page: { model: () => require('../models/pageModel'), name: (d) => d.name || d.title },
  city_page: { model: () => require('../models/cityPageModel'), name: () => '' },
};

const str = (v) => (typeof v === 'string' ? v : '');
const isHardCut = (title, name) => title.length > 60 || hasMarkupJunk(title) || (name.length > 70 && title === name.slice(0, 70));

/**
 * Pure planner. Returns { set: {dotted.path: value}, rows: [{field, from, to}] }; empty when nothing to do.
 * `used` is the Set of titles already taken, so rebuilt titles stay unique.
 */
function planDoc(kind, doc, used = new Set()) {
  const cfg = KINDS[kind];
  const name = str(cfg.name(doc));
  const g = (doc.seo && doc.seo.general) || {};
  const set = {};
  const rows = [];

  const oldTitle = str(g.metaTitle) || str(doc.metaTitle);
  if (oldTitle && isHardCut(oldTitle, name)) {
    // Source is the name when the title is a cut of it, else the stored title itself (custom text).
    const fromName = name && (oldTitle === name.slice(0, 70) || name.startsWith(oldTitle.replace(/…$/, '')));
    const next = smartTitle(fromName ? name : oldTitle, { max: 60, brand: 'Jaipurio', used });
    if (next && next !== oldTitle) {
      set['seo.general.metaTitle'] = next;
      if (!str(doc.seoTitle) || str(doc.seoTitle) === oldTitle || str(doc.seoTitle).length > 60) set.seoTitle = next;
      rows.push({ field: 'metaTitle', from: oldTitle, to: next });
    }
  }

  const oldDesc = str(g.metaDescription) || str(doc.metaDescription);
  if (oldDesc && hasMarkupJunk(oldDesc)) {
    const flat = str(doc.seoDescription);
    const next = flat && !hasMarkupJunk(flat) && flat.length <= 320 ? flat.trim() : cleanDescription(oldDesc, 160);
    if (next && next !== oldDesc) {
      set['seo.general.metaDescription'] = next;
      if (!str(doc.seoDescription) || hasMarkupJunk(doc.seoDescription)) set.seoDescription = next;
      rows.push({ field: 'metaDescription', from: oldDesc, to: next });
    }
  }
  return { set, rows };
}

const csv = (v) => `"${String(v).replace(/"/g, '""').replace(/\s+/g, ' ')}"`;

async function run({ apply, only }) {
  require('dotenv').config();
  const mongoose = require('mongoose');
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  console.log(`# ${apply ? 'APPLYING CHANGES' : 'DRY RUN (nothing is written; add --apply to write)'}`);
  console.log('kind,id,field,old_len,new_len,old,new');
  const totals = {};
  try {
    for (const kind of Object.keys(KINDS)) {
      if (only && only !== kind) continue;
      const coll = KINDS[kind].model().collection; // native: no schema defaults, no timestamps, no hooks
      const docs = await coll.find({}).toArray();
      // Titles that are already fine stay reserved so a rebuilt title never duplicates them.
      const used = new Set(docs.map((d) => str(d.seo && d.seo.general && d.seo.general.metaTitle)).filter((t) => t && t.length <= 60));
      const stats = { checked: docs.length, titles: 0, descriptions: 0, written: 0 };
      const ops = [];
      for (const d of docs) {
        const { set, rows } = planDoc(kind, d, used);
        if (!rows.length) continue;
        for (const r of rows) {
          stats[r.field === 'metaTitle' ? 'titles' : 'descriptions'] += 1;
          console.log([kind, d._id, r.field, r.from.length, r.to.length, csv(r.from), csv(r.to)].join(','));
        }
        ops.push({ updateOne: { filter: { _id: d._id }, update: { $set: set } } });
      }
      if (apply && ops.length) {
        const res = await coll.bulkWrite(ops, { ordered: false });
        stats.written = res.modifiedCount;
      }
      totals[kind] = stats;
    }
  } finally {
    await mongoose.disconnect();
  }
  console.log(`# summary ${JSON.stringify(totals)}`);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const only = (args.find((a) => a.startsWith('--only=')) || '').split('=')[1] || '';
  run({ apply: args.includes('--apply'), only }).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}

module.exports = { planDoc, isHardCut };
