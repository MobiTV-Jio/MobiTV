package com.vistaar.tv

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView

/** Jio TV: categories (genre or language)  | channel list | preview of the focused channel. */
class LiveTvActivity : Activity() {
    private companion object { const val REQ_PLAY = 1 }
    private data class Cat(val lang: Int, val label: String, val count: Int) // lang -1 = all

    private lateinit var header: Header
    private lateinit var catList: RecyclerView
    private lateinit var chList: RecyclerView
    private lateinit var empty: TextView
    private lateinit var backdrop: ArtView
    private lateinit var pArt: ArtView
    private lateinit var pLogo: LogoBox
    private lateinit var pLang: TextView
    private lateinit var pMeta: TextView
    private lateinit var pTitle: TextView
    private lateinit var pSub: TextView
    private lateinit var pStart: TextView
    private lateinit var pEnd: TextView
    private lateinit var pBar: Bar
    private lateinit var pDesc: TextView
    private lateinit var watchBtn: View

    private var cats: List<Cat> = emptyList()
    private var cat = -1
    private var channels: List<Channel> = emptyList()
    private var previewCh: Channel? = null
    private val pp by lazy { PreviewPlayer(this) }
    private var byGenre = true
    private lateinit var tabGenre: LinearLayout
    private lateinit var tabLang: LinearLayout
    private val ui = Handler(Looper.getMainLooper())

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        Store.init(this)
        if (!Store.hasAccess) { startActivity(Intent(this, SplashActivity::class.java)); finish(); return }
        header = Header(this, LiveTvActivity::class.java)
        byGenre = Store.prefs.getBoolean("liveByGenre", true)
        backdrop = ArtView(this).apply { alpha = 0.28f }

        catList = RecyclerView(this).apply { layoutManager = LinearLayoutManager(context); adapter = CatAdapter(); itemAnimator = null; noClip(); setPadding(px(8), px(4), px(8), px(4)) }
        chList = RecyclerView(this).apply { layoutManager = LinearLayoutManager(context); adapter = ChAdapter(); itemAnimator = null; noClip(); setPadding(px(8), px(8), px(8), px(40)) }
        empty = txt("Checking which channels your plan includes…", 24, N.MUTED).apply { visibility = View.GONE }

        pArt = ArtView(this); pLogo = LogoBox(this, 64, 14)
        pLang = txt("", 18, N.TEXT2); pMeta = txt("", 20, N.MUTED); pTitle = txt("", 40, N.TEXT, 600).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END }
        pSub = txt("", 20, N.MUTED); pStart = txt("", 18, N.MUTED, mono = true); pEnd = txt("", 18, N.MUTED, mono = true)
        pBar = Bar(this, px(3)); pDesc = txt("", 22, N.TEXT2).apply { maxLines = 4; ellipsize = TextUtils.TruncateAt.END; setLineSpacing(0f, 1.3f) }
        watchBtn = LinearLayout(this).apply {
            gravity = Gravity.CENTER; focusSkin(px(14), N.FILL, 1.04f); setPadding(px(28), 0, px(28), 0)
            addView(icon(R.drawable.ic_play, 22, N.TEXT, "p"), LinearLayout.LayoutParams(px(22), px(22)))
            addView(txt("Watch", 22, N.TEXT, 500, tag = "p"), LinearLayout.LayoutParams(-2, -2).apply { marginStart = px(12) })
            setOnClickListener { previewCh?.let { play(it) } }
        }
        val scheduleBtn = LinearLayout(this).apply {
            gravity = Gravity.CENTER; focusSkin(px(14), N.HAIR, 1.04f); setPadding(px(28), 0, px(28), 0)
            addView(txt("Schedule", 22, N.TEXT2, 500, tag = "p")); setOnClickListener { goTo(GuideActivity::class.java) }
        }
        val artBox = FrameLayout(this).apply {
            clipRound(px(24))
            addView(pArt, FrameLayout.LayoutParams(-1, -1))
            addView(pp.view, FrameLayout.LayoutParams(-1, -1))
            addView(View(context).apply { background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0x0007080A, 0xBF07080A.toInt())) }, FrameLayout.LayoutParams(-1, -1))
            addView(liveBadge(), FrameLayout.LayoutParams(-2, -2).apply { setMargins(px(20), px(20), 0, 0) })
            addView(pLogo, FrameLayout.LayoutParams(px(64), px(64), Gravity.BOTTOM).apply { setMargins(px(20), 0, 0, px(20)) })
            addView(pLang, FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.END).apply { setMargins(0, 0, px(20), px(24)) })
        }
        val aside = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(artBox, LinearLayout.LayoutParams(-1, px(356)))
            addView(pSub, LinearLayout.LayoutParams(-2, -2).apply { topMargin = px(24) })
            addView(pTitle, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(8) })
            addView(pMeta, LinearLayout.LayoutParams(-2, -2).apply { topMargin = px(8) })
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                addView(pStart); addView(pBar, LinearLayout.LayoutParams(0, px(6), 1f).apply { setMargins(px(16), 0, px(16), 0) }); addView(pEnd)
            }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(20) })
            addView(pDesc, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(20) })
            addView(LinearLayout(context).apply {
                noClip(); addView(watchBtn, LinearLayout.LayoutParams(-2, px(60)))
                addView(scheduleBtn, LinearLayout.LayoutParams(-2, px(60)).apply { marginStart = px(16) })
            }, LinearLayout.LayoutParams(-2, -2).apply { topMargin = px(24) })
            addView(txt("OK to watch  ·  Hold OK to favourite  ·  ◀ categories", 18, N.DIM), LinearLayout.LayoutParams(-2, -2).apply { topMargin = px(20) })
        }
        val body = LinearLayout(this).apply {
            noClip()
            fun tab(label: String, genre: Boolean) = LinearLayout(context).apply {
                gravity = Gravity.CENTER; setPadding(px(12), 0, px(12), 0)
                addView(txt(label, 20, N.TEXT, 500, tag = "p"))
                setOnClickListener { if (byGenre != genre) { byGenre = genre; Store.prefs.edit().putBoolean("liveByGenre", genre).apply(); cat = -1; refresh(); paintTabs() } }
            }
            tabGenre = tab("Genre", true); tabLang = tab("Language", false); paintTabs()
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL; noClip()
                addView(LinearLayout(context).apply {
                    noClip(); setPadding(px(8), px(4), px(8), px(8))
                    addView(tabGenre, LinearLayout.LayoutParams(0, px(52), 1f)); addView(tabLang, LinearLayout.LayoutParams(0, px(52), 1f).apply { marginStart = px(8) })
                })
                addView(catList, LinearLayout.LayoutParams(-1, 0, 1f))
            }, LinearLayout.LayoutParams(px(316), -1))
            addView(FrameLayout(context).apply { noClip(); addView(chList, FrameLayout.LayoutParams(-1, -1)); addView(empty, FrameLayout.LayoutParams(-2, -2).apply { topMargin = px(40); marginStart = px(24) }) },
                LinearLayout.LayoutParams(px(716), -1).apply { marginStart = px(32) })
            addView(aside, LinearLayout.LayoutParams(0, -1, 1f).apply { marginStart = px(48) })
        }
        setContentView(FrameLayout(this).apply {
            setBackgroundColor(N.BG); noClip()
            addView(backdrop, FrameLayout.LayoutParams(px(1100), -1, Gravity.END))
            addView(View(context).apply { background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(N.BG, N.BG, 0x9907080A.toInt())) }, FrameLayout.LayoutParams(-1, -1))
            addView(body, FrameLayout.LayoutParams(-1, -1).apply { setMargins(px(88), px(160), px(96), px(54)) })
            addView(header.view, header.layoutParams())
        })
    }

    override fun onResume() {
        super.onResume()
        if (!Store.hasAccess) return
        Catalog.onChange = { refresh() }
        previewCh?.let { pp.show(it) }
        Catalog.start(false); refresh()
    }

    override fun onPause() { super.onPause(); Catalog.onChange = null; pp.release() }

    private fun play(ch: Channel) { startActivityForResult(Intent(this, PlayerActivity::class.java).putExtra("id", ch.id).putExtra("ids", channels.map { it.id }.toLongArray()), REQ_PLAY) }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        super.onActivityResult(req, res, data)
        if (req == REQ_PLAY) data?.getLongExtra("id", -1)?.let { if (it >= 0) chList.focusPosition(channels.indexOfFirst { c -> c.id == it }) }
    }

    private fun refresh() {
        header.update()
        val playable = Catalog.playableChannels()
        val key = { c: Channel -> if (byGenre) (if (c.cat in GENRES) c.cat else 0) else c.lang }
        val byLang = playable.groupBy(key)
        val order = Order.arrange(if (byGenre) (GENRES.keys + 0).filter { it in byLang }
            else byLang.keys.sortedWith(compareBy({ if (it == 1) 0 else if (it == 6) 1 else 2 }, { -byLang.getValue(it).size })), orderKey()) { it.toString() }
        val newCats = listOf(Cat(-1, "All channels", playable.size)) + order.map { Cat(it, if (byGenre) GENRES[it] ?: "Other" else langName(it), byLang.getValue(it).size) }
        if (newCats != cats) updateCats(newCats)
        if (cats.none { it.lang == cat }) cat = -1
        val newList = if (cat == -1) playable else playable.filter { key(it) == cat }
        val firstFill = channels.isEmpty() && newList.isNotEmpty()
        if (newList != channels) { // diff, don't rebind: the scan adds channels while the user is browsing and a rebind drops focus
            val old = channels; channels = newList
            DiffUtil.calculateDiff(object : DiffUtil.Callback() {
                override fun getOldListSize() = old.size
                override fun getNewListSize() = newList.size
                override fun areItemsTheSame(o: Int, n: Int) = old[o].id == newList[n].id
                override fun areContentsTheSame(o: Int, n: Int) = o == n && old[o] == newList[n] // moved rows rebind: their number changed
            }).dispatchUpdatesTo(chList.adapter!!)
        }
        empty.visibility = if (channels.isEmpty()) View.VISIBLE else View.GONE
        if (previewCh == null || channels.none { it.id == previewCh?.id }) channels.firstOrNull()?.let { preview(it) }
        if (firstFill) chList.post { chList.findViewHolderForAdapterPosition(0)?.itemView?.requestFocus() }
    }

    /** Counts tick up while the plan is scanned; update them in place so the focused category isn't rebound (that drops focus). */
    private fun updateCats(newCats: List<Cat>) {
        val focused = (catList.focusedChild?.tag as? Cat)?.lang
        val sameKeys = newCats.map { it.lang } == cats.map { it.lang }
        cats = newCats
        if (sameKeys) {
            for (i in 0 until catList.childCount) {
                val v = catList.getChildAt(i) as LinearLayout
                val c = cats.getOrNull(catList.getChildAdapterPosition(v)) ?: continue
                v.tag = c; if (!mover.on) (v.getChildAt(1) as TextView).text = c.count.toString()
            }
        } else {
            catList.adapter?.notifyDataSetChanged()
            val pos = cats.indexOfFirst { it.lang == focused }
            if (focused != null && pos >= 0) catList.post { catList.findViewHolderForAdapterPosition(pos)?.itemView?.requestFocus() }
        }
    }

    /** Hold OK on a category to move it with Up/Down; the order is remembered separately for genres and languages. */
    private fun orderKey() = "jio." + if (byGenre) "genre" else "lang"
    private val mover by lazy {
        Mover(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, 1, { cats.size }, { f, t -> moveCat(f, t) }, { p -> catList.adapter?.notifyItemChanged(p) },
            px(14), { catList.findViewHolderForAdapterPosition(it)?.itemView })
    }
    private fun moveCat(from: Int, to: Int) {
        cats = Order.moved(cats, from, to)
        catList.adapter?.apply { notifyItemMoved(from, to); notifyItemChanged(from); notifyItemChanged(to) }
        Order.save(orderKey(), cats.drop(1).map { it.lang.toString() })
        catList.post { catList.findViewHolderForAdapterPosition(to)?.itemView?.requestFocus() }
    }

    private fun preview(ch: Channel) {
        if (previewCh?.id == ch.id) return
        previewCh = ch
        pp.show(ch)
        backdrop.setStyle(ch.id.toInt()); pArt.setStyle(ch.id.toInt()); pLogo.bind(ch)
        pLang.text = langName(ch.lang) + if (ch.hd) " · HD" else ""
        pSub.text = "${Catalog.label(ch)} · ${Catalog.numberOf(ch.id)}"; pTitle.text = Catalog.label(ch); pMeta.text = ""; pDesc.text = ""
        pStart.text = ""; pEnd.text = ""; pBar.progress = 0f
        Epg.load(ch.id) { list ->
            if (previewCh?.id != ch.id) return@load
            val p = Epg.now(list) ?: return@load
            pTitle.text = p.title; pMeta.text = "Live · until ${fmt(p.end)}"; pDesc.text = p.desc
            pStart.text = fmt(p.start); pEnd.text = fmt(p.end)
            pBar.progress = (System.currentTimeMillis() - p.start).toFloat() / (p.end - p.start).coerceAtLeast(1)
        }
    }

    private inner class CatAdapter : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        override fun getItemCount() = cats.size
        override fun onCreateViewHolder(parent: ViewGroup, t: Int): RecyclerView.ViewHolder {
            val c = this@LiveTvActivity
            val row = LinearLayout(c).apply {
                gravity = Gravity.CENTER_VERTICAL; setPadding(px(20), 0, px(20), 0)
                layoutParams = RecyclerView.LayoutParams(-1, px(64)).apply { bottomMargin = px(6) }
                addView(txt("", 22, N.TEXT, 500).apply { id = View.generateViewId() }, LinearLayout.LayoutParams(0, -2, 1f))
                addView(txt("", 18, N.DIM, mono = true))
                isFocusable = true; isClickable = true
                setOnFocusChangeListener { v, f ->
                    val c = v.tag as? Cat ?: return@setOnFocusChangeListener
                    (v as LinearLayout).paintCat(px(14), c.lang == cat, f)
                    if (f) ui.postDelayed({ if (v.hasFocus()) select(c.lang) }, 220) // browsing categories switches the list
                }
            }
            return object : RecyclerView.ViewHolder(row) {}
        }

        override fun onBindViewHolder(h: RecyclerView.ViewHolder, p: Int) {
            val c = cats[p]; val row = h.itemView as LinearLayout
            row.tag = c
            (row.getChildAt(0) as TextView).text = c.label
            (row.getChildAt(1) as TextView).text = if (mover.on && p == mover.cur) "▲▼" else c.count.toString()
            row.paintCat(px(14), c.lang == cat, row.isFocused)
            if (mover.on && p == mover.cur) row.lifted(px(14), true)
            row.setOnClickListener { select(c.lang) }
            row.setOnLongClickListener { mover.begin(this@LiveTvActivity, h.bindingAdapterPosition) }
            row.setOnKeyListener { _, code, e -> mover.key(h.bindingAdapterPosition, code, e) || catList.stepFocus(h.bindingAdapterPosition, code, e, cats.size) }
        }
    }

    /** Down on the last channel stays put; Left goes back to the open category, not whichever row is nearest. */
    private fun chKey(code: Int, e: KeyEvent, pos: Int): Boolean {
        if (code == KeyEvent.KEYCODE_DPAD_LEFT && e.action == KeyEvent.ACTION_DOWN) {
            val pos = cats.indexOfFirst { it.lang == cat }.coerceAtLeast(0)
            (catList.layoutManager as LinearLayoutManager).scrollToPosition(pos)
            catList.post { catList.findViewHolderForAdapterPosition(pos)?.itemView?.requestFocus() }
            return true
        }
        return chList.stepFocus(pos, code, e, channels.size)
    }

    private fun paintTabs() {
        tabGenre.focusSkin(px(14), if (byGenre) N.SEL else N.FILL, 1.03f)
        tabLang.focusSkin(px(14), if (!byGenre) N.SEL else N.FILL, 1.03f)
        listOf(tabGenre, tabLang).forEach { if (it.isFocused) it.background = rr(N.TEXT, px(14)) } // focusSkin reset the fill under the cursor
    }

    private fun select(lang: Int) {
        if (cat == lang) return
        cat = lang; refresh()
        chList.scrollToPosition(0)
        for (i in 0 until catList.childCount) { // repaint in place: rebinding would drop focus
            val v = catList.getChildAt(i) as LinearLayout
            (v.tag as? Cat)?.let { v.paintCat(px(14), it.lang == cat, v.isFocused) }
        }
    }

    private inner class ChAdapter : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        override fun getItemCount() = channels.size
        override fun onCreateViewHolder(parent: ViewGroup, t: Int): RecyclerView.ViewHolder {
            val c = this@LiveTvActivity
            val num = c.txt("", 22, N.MUTED, mono = true, tag = "s")
            val logo = LogoBox(c, 56, 12)
            val name = c.txt("", 22, N.TEXT, 600, tag = "p").apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
            val prog = c.txt("", 20, N.MUTED, tag = "s").apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }
            val bar = Bar(c, px(2)); val star = c.icon(R.drawable.ic_star, 22, N.ACCENT, "a")
            val row = LinearLayout(c).apply {
                gravity = Gravity.CENTER_VERTICAL; setPadding(px(24), 0, px(24), 0); focusSkin(px(16), Color.TRANSPARENT, 1.03f)
                layoutParams = RecyclerView.LayoutParams(-1, px(96)).apply { bottomMargin = px(8) }
                addView(num, LinearLayout.LayoutParams(px(56), -2))
                addView(logo, LinearLayout.LayoutParams(px(56), px(56)).apply { marginEnd = px(20) })
                addView(LinearLayout(c).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(LinearLayout(c).apply { gravity = Gravity.CENTER_VERTICAL; addView(name, LinearLayout.LayoutParams(0, -2, 1f)); addView(star, LinearLayout.LayoutParams(px(22), px(22)).apply { marginStart = px(10) }) })
                    addView(prog, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(4) })
                    addView(bar, LinearLayout.LayoutParams(px(220), px(4)).apply { topMargin = px(8) })
                }, LinearLayout.LayoutParams(0, -2, 1f))
                addView(liveBadge())
            }
            val refs = arrayOf<Any?>(num, logo, name, prog, bar, star, null) // [6] = channel currently bound
            row.tag = refs
            val skin = row.onFocusChangeListener
            row.setOnFocusChangeListener { x, f -> skin.onFocusChange(x, f); if (f) (refs[6] as? Channel)?.let { preview(it) } }
            return object : RecyclerView.ViewHolder(row) {}
        }

        override fun onBindViewHolder(h: RecyclerView.ViewHolder, p: Int) {
            val ch = channels[p]; val row = h.itemView
            @Suppress("UNCHECKED_CAST") val v = row.tag as Array<Any?>
            v[6] = ch
            (v[0] as TextView).text = Catalog.numberOf(ch.id).toString(); (v[1] as LogoBox).bind(ch)
            (v[2] as TextView).text = if (Catalog.isBad(ch.id)) "${Catalog.label(ch)}  ·  may not play" else Catalog.label(ch); (v[3] as TextView).text = langName(ch.lang); (v[4] as Bar).progress = 0f
            (v[5] as View).visibility = if (Catalog.isFav(ch.id)) View.VISIBLE else View.GONE
            Epg.load(ch.id) { list ->
                if (h.bindingAdapterPosition != p || channels.getOrNull(p)?.id != ch.id) return@load
                Epg.now(list)?.let { pr -> (v[3] as TextView).text = pr.title; (v[4] as Bar).progress = (System.currentTimeMillis() - pr.start).toFloat() / (pr.end - pr.start).coerceAtLeast(1) }
            }
            row.setOnClickListener { play(ch) }
            row.setOnLongClickListener { Catalog.toggleFav(ch.id); notifyItemChanged(p); true }
            row.setOnKeyListener { _, code, e -> chKey(code, e, h.bindingAdapterPosition) }
        }
    }
}
