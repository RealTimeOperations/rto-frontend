import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import Penalties from './Penalties'
import FMOStatistics from './FMOStatistics'
import { resetMonitoringTabs } from '../../lib/resetTabs'
import { toBlob } from 'html-to-image'

type Row = Record<string, any>
type View = 'dashboard' | 'list' | 'fmo'

type Props = {
  onHomeClick?: () => void
  permissions?: any
}

// ✅ Supabase timestamptz ko UTC samajh kar store karta hai (Python naive local time bhejta hai) —
// is liye offset ignore kar ke string ko LOCAL time samjho, taake pill ka time notification se match kare
function parseLocal(s: string): Date {
  const clean = String(s).replace('Z', '').replace(/[+-]\d{2}:\d{2}$/, '').replace(' ', 'T')
  const d = new Date(clean)
  return isNaN(d.getTime()) ? new Date(s) : d
}

/* ✅ Circular percentage ring (donut chart) — responsive */
function RingChart({ label, value, percent, color }: { label: string; value: number; percent: number; color: string }) {
  const r = 40
  const c = 2 * Math.PI * r
  const off = c - (Math.max(0, Math.min(100, percent)) / 100) * c
  return (
    <div className="flex flex-col items-center gap-1 sm:gap-2">
      <div className="relative h-20 w-20 sm:h-28 sm:w-28 md:h-32 md:w-32 lg:h-36 lg:w-36">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="9" />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={off}
            className="transition-all duration-700 ease-out"
            style={{ filter: `drop-shadow(0 0 6px ${color}66)` }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg sm:text-2xl md:text-3xl lg:text-4xl font-extrabold" style={{ color }}>
            {Math.round(percent)}%
          </span>
          <span className="text-[9px] sm:text-[11px] md:text-xs font-bold text-white/50">{value}</span>
        </div>
      </div>
      <span className="text-[10px] sm:text-xs md:text-sm font-bold tracking-wide text-white/70 text-center leading-tight">{label}</span>
    </div>
  )
}

// ✅ Title case — har word ka sirf pehla letter capital (MUHAMMAD SALEEM → Muhammad Saleem)
function titleCase(s: string) {
  return String(s || '')
    .toLowerCase()
    .replace(/\S+/g, w => w.charAt(0).toUpperCase() + w.slice(1))
}

// ✅ "Yes" normalize (FMO / TM imposed flags)
function isYes(v: any) {
  const s = String(v ?? '').trim().toLowerCase()
  return s === 'yes' || s === '1' || s === 'true' || s === 'y'
}

// ✅ Complains Summary rows (image jaisi layout)
const CS_ROWS = [
  { key: 'helpline', label: '1139 Helpline', icon: 'headset', badge: 'border-sky-400/30 bg-sky-500/10 text-sky-300' },
  { key: 'cmportal', label: 'CM Portal', icon: 'monitor', badge: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300' },
  { key: 'cmosmu', label: 'CMO-SMU', icon: 'users', badge: 'border-purple-400/30 bg-purple-500/10 text-purple-300' },
  { key: 'spa', label: 'SPA Portal', icon: 'doc', badge: 'border-teal-400/30 bg-teal-500/10 text-teal-300' },
  { key: 'website', label: 'Public Website', icon: 'globe', badge: 'border-amber-400/30 bg-amber-500/10 text-amber-300' },
  { key: 'obs', label: 'Observations', icon: 'eye', badge: 'border-slate-400/30 bg-slate-500/10 text-slate-300' },
  { key: 'imu', label: 'IMU Complaints', icon: 'alert', badge: 'border-rose-400/30 bg-rose-500/10 text-rose-300' },
  { key: 'shahri', label: 'Suthra Punjab Shehri', icon: 'building', badge: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300' },
]
function CsIcon({ name }: { name: string }) {
  const cls = 'h-3.5 w-3.5'
  switch (name) {
    case 'headset': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6" /><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z" /><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" /></svg>)
    case 'monitor': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>)
    case 'users': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>)
    case 'doc': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /></svg>)
    case 'globe': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>)
    case 'eye': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>)
    case 'alert': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>)
    case 'building': return (<svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="2" width="16" height="20" rx="2" /><line x1="9" y1="6" x2="10" y2="6" /><line x1="14" y1="6" x2="15" y2="6" /><line x1="9" y1="10" x2="10" y2="10" /><line x1="14" y1="10" x2="15" y2="10" /><line x1="9" y1="14" x2="10" y2="14" /><line x1="14" y1="14" x2="15" y2="14" /><path d="M10 22v-4h4v4" /></svg>)
    default: return null
  }
}
const CS_TOTAL_CLS = 'text-base sm:text-lg font-extrabold bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]'
const CS_RES_CLS = 'text-base sm:text-lg font-extrabold bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]'
const CS_PEND_CLS = 'text-base sm:text-lg font-extrabold bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]'

export default function PenaltiesDashboard({ onHomeClick, permissions }: Props) {
  const navigate = useNavigate()

  // ✅ Tab persistence: refresh par wahi tab khule
  const [view, setView] = useState<View>(() => {
    try {
      const saved = localStorage.getItem('rto_penalties_tab') as View | null
      if (saved && ['dashboard', 'list', 'fmo'].includes(saved)) return saved
    } catch {}
    return 'dashboard'
  })
  useEffect(() => {
    try { localStorage.setItem('rto_penalties_tab', view) } catch {}
  }, [view])

  const [penalties, setPenalties] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  // ✅ lastUpdated ka ms mirror (ref + localStorage) — change detection ke liye
  //    (state updater ke andar side-effect NAHI karte — wahi purana bug tha)
  const lastUpdatedMsRef = useRef<number>((() => {
    try {
      const t = localStorage.getItem('rto_pen_last_data_update')
      const d = t ? new Date(t).getTime() : 0
      return isNaN(d) ? 0 : d
    } catch { return 0 }
  })())
  // ✅ Last NOTIFIED data time (persisted) — pill marker se ALAG,
  //    taake missed update (jab monitoring band thi) hamesha notify ho
  const lastNotifiedMsRef = useRef<number>((() => {
    try { return Number(localStorage.getItem('rto_pen_last_notified_ms')) || 0 } catch { return 0 }
  })())

  // Server status (penalties heartbeat id = 3)
  const [serverStatus, setServerStatus] = useState<'live' | 'error'>(() => {
    try { return localStorage.getItem('rto_pen_server_status') === 'error' ? 'error' : 'live' } catch { return 'live' }
  })
  const statusRef = useRef<'live' | 'error'>(serverStatus)
  const lastErrMsgRef = useRef<string>((() => {
    try {
      const saved = localStorage.getItem('rto_pen_latest_notification')
      const n = saved ? JSON.parse(saved) : null
      return n?.type === 'error' ? String(n.message || '') : ''
    } catch { return '' }
  })())
  function setStatus(s: 'live' | 'error') {
    if (statusRef.current === s) return
    statusRef.current = s
    setServerStatus(s)
    try { localStorage.setItem('rto_pen_server_status', s) } catch {}
  }

  // Notifications
  const [notifications, setNotifications] = useState<{ id: number; type: 'success' | 'error'; message: string; time: string; unread?: boolean }[]>(() => {
    try {
      const saved = localStorage.getItem('rto_pen_latest_notification')
      if (saved) {
        const item = JSON.parse(saved)
        if (item && item.message) return [item]
      }
    } catch {}
    return []
  })
  const [unread, setUnread] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('rto_pen_latest_notification')
      if (saved) return JSON.parse(saved)?.unread ? 1 : 0
    } catch {}
    return 0
  })
  const [popup, setPopup] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  // ✅ HND Office secret report popup — sirf "Penalties" heading par double-click se khulta hai
  // ✅ Office sections toggle — default HIDDEN, button se open/close
  const [showHnd, setShowHnd] = useState(false)
  const [showFaq, setShowFaq] = useState(false)
  const [hndReportOpen, setHndReportOpen] = useState(false)
  const hndReportRef = useRef<HTMLDivElement>(null)
  const reportHeadingRef = useRef<HTMLDivElement>(null)
  const [copying, setCopying] = useState(false)

  // ✅ FaqirWali Office secret report popup — sirf "Penalties" heading par double-click se khulta hai
  const [faqirwaliReportOpen, setFaqirwaliReportOpen] = useState(false)
  const faqirwaliReportRef = useRef<HTMLDivElement>(null)
  const faqirwaliReportHeadingRef = useRef<HTMLDivElement>(null)
  const [faqirwaliCopying, setFaqirwaliCopying] = useState(false)

  // ✅ Report heading date label (dd Mmm yyyy)
  const hndReportDateLabel = useMemo(
    () => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    []
  )

  // ✅ Copy Report as image — SIRF report area copy hoga (buttons include nahi honge)
  async function copyHndReportAsImage() {
    if (!hndReportRef.current || copying) return
    setCopying(true)
    const headingEl = reportHeadingRef.current
    headingEl?.classList.remove('hidden')   // ✅ Copy ke waqt heading temporary show
    try {
      const blob = await toBlob(hndReportRef.current, { pixelRatio: 2 })   // ✅ transparent corners → rounded card
      if (!blob) throw new Error('Image not generated')
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && 'write' in navigator.clipboard) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'Penalties-Report.png'
        a.click()
        URL.revokeObjectURL(url)
      }
    } catch (e: any) {
      alert(`Copy failed: ${e?.message ?? e}`)
    } finally {
      headingEl?.classList.add('hidden')   // ✅ copy ke baad wapis hide
      setCopying(false)
    }
  }

  // ✅ Copy FaqirWali Report as image — SIRF report area copy hoga (buttons include nahi honge)
  async function copyFaqirwaliReportAsImage() {
    if (!faqirwaliReportRef.current || faqirwaliCopying) return
    setFaqirwaliCopying(true)
    const headingEl = faqirwaliReportHeadingRef.current
    headingEl?.classList.remove('hidden')
    try {
      const blob = await toBlob(faqirwaliReportRef.current, { pixelRatio: 2 })
      if (!blob) throw new Error('Image not generated')
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && 'write' in navigator.clipboard) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'FaqirWali-Penalties-Report.png'
        a.click()
        URL.revokeObjectURL(url)
      }
    } catch (e: any) {
      alert(`Copy failed: ${e?.message ?? e}`)
    } finally {
      headingEl?.classList.add('hidden')
      setFaqirwaliCopying(false)
    }
  }

  // ✅ Copy Complains Summary as image — SIRF table area copy hogi (buttons include nahi honge)
  async function copyCsReportAsImage() {
    if (!csReportRef.current || csCopying) return
    setCsCopying(true)
    const headingEl = csHeadingRef.current
    headingEl?.classList.remove('hidden')   // ✅ Copy ke waqt heading temporary show
    // ✅ Cross buttons copy image mein nahi dikhenge
    const xBtns = Array.from(csReportRef.current.querySelectorAll<HTMLElement>('[data-csonly]'))
    xBtns.forEach(b => { b.style.display = 'none' })
    try {
      const blob = await toBlob(csReportRef.current, { pixelRatio: 2 })   // ✅ transparent corners → rounded card
      if (!blob) throw new Error('Image not generated')
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && 'write' in navigator.clipboard) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'Complains-Summary.png'
        a.click()
        URL.revokeObjectURL(url)
      }
    } catch (e: any) {
      alert(`Copy failed: ${e?.message ?? e}`)
    } finally {
      xBtns.forEach(b => { b.style.display = '' })   // ✅ cross buttons wapis show
      headingEl?.classList.add('hidden')   // ✅ copy ke baad wapis hide
      setCsCopying(false)
    }
  }

  // ✅ HND Popup Temporary Edits (double-click to edit)
  const HND_EDITS_KEY = 'rto_hnd_report_edits_temp'
  const [hndEdits, setHndEdits] = useState<Record<string, string>>({})
  const [editingHndKey, setEditingHndKey] = useState<string | null>(null)
  const [editHndVal, setEditHndVal] = useState('')

  // ✅ FaqirWali Popup Temporary Edits (double-click to edit)
  const FAQIRWALI_EDITS_KEY = 'rto_faqirwali_report_edits_temp'
  const [faqirwaliEdits, setFaqirwaliEdits] = useState<Record<string, string>>({})
  const [editingFaqirwaliKey, setEditingFaqirwaliKey] = useState<string | null>(null)
  const [editFaqirwaliVal, setEditFaqirwaliVal] = useState('')

  // ✅ Complains Summary popup — "Statistics" heading click se khulta hai
  const [csReportOpen, setCsReportOpen] = useState(false)
  const csReportRef = useRef<HTMLDivElement>(null)
  const csHeadingRef = useRef<HTMLDivElement>(null)
  const [csCopying, setCsCopying] = useState(false)
  // ✅ Complains Summary edits TEMPORARY hain — sirf popup khula hai tab tak, band hote hi reset
  const [csEdits, setCsEdits] = useState<Record<string, string>>({})
  const [editingCsKey, setEditingCsKey] = useState<string | null>(null)
  const [editCsVal, setEditCsVal] = useState('')
  // ✅ Skipped (crossed) rows — temporary, popup band hote hi reset
  const [csHidden, setCsHidden] = useState<Record<string, boolean>>({})
  useEffect(() => {
    // ✅ Open ya close — edits hamesha fresh (koi localStorage persist nahi)
    setCsEdits({})
    setEditingCsKey(null)
    setCsHidden({})
  }, [csReportOpen])
  const [notifOpen, setNotifOpen] = useState(false)
  const popupTimer = useRef<number | null>(null)
  const notifId = useRef(0)
    // ✅ HND Popup Edits Logic
  useEffect(() => {
    if (hndReportOpen) {
      try {
        const raw = sessionStorage.getItem(HND_EDITS_KEY)
        setHndEdits(raw ? JSON.parse(raw) : {})
      } catch { setHndEdits({}) }
      setEditingHndKey(null)
    } else {
      // ✅ Popup band hote hi temporary edits remove
      setHndEdits({})
      setEditingHndKey(null)
      try { sessionStorage.removeItem(HND_EDITS_KEY) } catch {}
    }
  }, [hndReportOpen])

  // ✅ FaqirWali Popup Edits Logic
  useEffect(() => {
    if (faqirwaliReportOpen) {
      try {
        const raw = sessionStorage.getItem(FAQIRWALI_EDITS_KEY)
        setFaqirwaliEdits(raw ? JSON.parse(raw) : {})
      } catch { setFaqirwaliEdits({}) }
      setEditingFaqirwaliKey(null)
    } else {
      setFaqirwaliEdits({})
      setEditingFaqirwaliKey(null)
      try { sessionStorage.removeItem(FAQIRWALI_EDITS_KEY) } catch {}
    }
  }, [faqirwaliReportOpen])

  const fmtNum = (s: string) => {
    const n = Number(s)
    return s !== '' && isFinite(n) ? n.toLocaleString() : s
  }
  function commitHndEdit(key: string) {
    const val = editHndVal.trim()
    setHndEdits(prev => {
      const next = { ...prev }
      if (val === '') delete next[key]
      else next[key] = val
      try { sessionStorage.setItem(HND_EDITS_KEY, JSON.stringify(next)) } catch {}
      return next
    })
    setEditingHndKey(null)
  }
  const hndEditInput = (key: string) => (
    <input
      autoFocus
      type="text"
      value={editHndVal}
      onChange={e => setEditHndVal(e.target.value)}
      onBlur={() => commitHndEdit(key)}
      onKeyDown={e => {
        if (e.key === 'Enter') commitHndEdit(key)
        else if (e.key === 'Escape') setEditingHndKey(null)
      }}
      className="w-24 sm:w-44 bg-[#021b16] border border-emerald-400/60 rounded-md px-2 py-1 text-emerald-200 text-sm sm:text-base font-bold text-right outline-none"
    />
  )
  const hndCellView = (key: string, computed: number | string, cls: string) => {
    if (editingHndKey === key) return hndEditInput(key)
    const ev = hndEdits[key]
    const shown = ev !== undefined ? fmtNum(ev) : (typeof computed === 'number' ? computed.toLocaleString() : computed)
    return (
      <span
        onDoubleClick={() => { setEditingHndKey(key); setEditHndVal(ev !== undefined ? ev : String(computed)) }}
        title="Double-click to edit (temporary)"
        className={`cursor-pointer ${cls}`}
      >
        {shown}
      </span>
    )
  }

  function commitFaqirwaliEdit(key: string) {
    const val = editFaqirwaliVal.trim()
    setFaqirwaliEdits(prev => {
      const next = { ...prev }
      if (val === '') delete next[key]
      else next[key] = val
      try { sessionStorage.setItem(FAQIRWALI_EDITS_KEY, JSON.stringify(next)) } catch {}
      return next
    })
    setEditingFaqirwaliKey(null)
  }
  const faqirwaliEditInput = (key: string) => (
    <input
      autoFocus
      type="text"
      value={editFaqirwaliVal}
      onChange={e => setEditFaqirwaliVal(e.target.value)}
      onBlur={() => commitFaqirwaliEdit(key)}
      onKeyDown={e => {
        if (e.key === 'Enter') commitFaqirwaliEdit(key)
        else if (e.key === 'Escape') setEditingFaqirwaliKey(null)
      }}
      className="w-24 sm:w-44 bg-[#021b16] border border-emerald-400/60 rounded-md px-2 py-1 text-emerald-200 text-sm sm:text-base font-bold text-right outline-none"
    />
  )
  const faqirwaliCellView = (key: string, computed: number | string, cls: string) => {
    if (editingFaqirwaliKey === key) return faqirwaliEditInput(key)
    const ev = faqirwaliEdits[key]
    const shown = ev !== undefined ? fmtNum(ev) : (typeof computed === 'number' ? computed.toLocaleString() : computed)
    return (
      <span
        onDoubleClick={() => { setEditingFaqirwaliKey(key); setEditFaqirwaliVal(ev !== undefined ? ev : String(computed)) }}
        title="Double-click to edit (temporary)"
        className={`cursor-pointer ${cls}`}
      >
        {shown}
      </span>
    )
  }

  // ✅ Complains Summary: edited value commit (sirf in-memory — popup band hote hi reset)
  function commitCsEdit(key: string) {
    const val = editCsVal.trim()
    setCsEdits(prev => {
      const next = { ...prev }
      if (val === '') delete next[key]
      else next[key] = val
      return next
    })
    setEditingCsKey(null)
  }
  const csCellView = (key: string, computed: number, cls: string) => {
    if (editingCsKey === key) return (
      <input
        autoFocus
        type="text"
        value={editCsVal}
        onChange={e => setEditCsVal(e.target.value)}
        onBlur={() => commitCsEdit(key)}
        onKeyDown={e => {
          if (e.key === 'Enter') commitCsEdit(key)
          else if (e.key === 'Escape') setEditingCsKey(null)
        }}
        className="w-14 sm:w-20 bg-[#021b16] border border-emerald-400/60 rounded-md px-2 py-0.5 text-emerald-200 text-sm font-bold text-right outline-none"
      />
    )
    const ev = csEdits[key]
    const shown = ev !== undefined ? fmtNum(ev) : computed.toLocaleString()
    return (
      <span
        onDoubleClick={() => { setEditingCsKey(key); setEditCsVal(ev !== undefined ? ev : String(computed)) }}
        title="Double-click to edit (temporary)"
        className={`cursor-pointer ${cls}`}
      >
        {shown}
      </span>
    )
  }
  // ✅ Description label bhi editable (double-click) — temporary
  const csLabelView = (key: string, defaultLabel: string, cls: string) => {
    const k = `${key}_label`
    if (editingCsKey === k) return (
      <input
        autoFocus
        type="text"
        value={editCsVal}
        onChange={e => setEditCsVal(e.target.value)}
        onBlur={() => commitCsEdit(k)}
        onKeyDown={e => {
          if (e.key === 'Enter') commitCsEdit(k)
          else if (e.key === 'Escape') setEditingCsKey(null)
        }}
        className="w-28 sm:w-40 bg-[#021b16] border border-emerald-400/60 rounded-md px-2 py-0.5 text-emerald-200 text-xs sm:text-sm font-semibold text-left outline-none"
      />
    )
    const ev = csEdits[k]
    const shown = ev !== undefined ? ev : defaultLabel
    return (
      <span
        onDoubleClick={() => { setEditingCsKey(k); setEditCsVal(ev !== undefined ? ev : defaultLabel) }}
        title="Double-click to edit name (temporary)"
        className={`cursor-pointer ${cls}`}
      >
        {shown}
      </span>
    )
  }
  // ✅ Grand Total = sirf VISIBLE rows ka sum (skipped rows include nahi)
  const csNum = (key: string) => {
    const v = csEdits[key]
    if (v === undefined) return 0
    const n = Number(String(v).replace(/,/g, ''))
    return isFinite(n) ? n : 0
  }
  const csVisibleRows = CS_ROWS.filter(r => !csHidden[r.key])
  const csGrandTotal = csVisibleRows.reduce((s, r) => s + csNum(`${r.key}_total`), 0)
  const csGrandResolved = csVisibleRows.reduce((s, r) => s + csNum(`${r.key}_resolved`), 0)
  const csGrandPending = csVisibleRows.reduce((s, r) => s + csNum(`${r.key}_pending`), 0)

  function pushNotification(type: 'success' | 'error', message: string, at?: Date) {
    notifId.current += 1
    const d = at ?? new Date()
    const item = {
      id: notifId.current,
      type,
      message,
      time: d.toLocaleString('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }),
    }
    const savedItem = { ...item, unread: true }
    setNotifications([savedItem])
    setUnread(1)
    try { localStorage.setItem('rto_pen_latest_notification', JSON.stringify(savedItem)) } catch {}
    setPopup({ type, message })
    if (popupTimer.current) window.clearTimeout(popupTimer.current)
    popupTimer.current = window.setTimeout(() => setPopup(null), 1000)
  }
  function notifyError(msg: string) {
    if (statusRef.current !== 'error' || lastErrMsgRef.current !== msg) {
      pushNotification('error', msg)
    }
    lastErrMsgRef.current = msg
    setStatus('error')
  }

  const lastHbKeyRef = useRef<string>((() => {
    try { return localStorage.getItem('rto_pen_hb_key') || '' } catch { return '' }
  })())
  // ✅ Last sync time (fetched_at max) — data change detection ke liye (race-free, persists across mounts)
  const lastSyncMsRef = useRef<number>((() => {
    try { return Number(localStorage.getItem('rto_pen_last_sync_ms')) || 0 } catch { return 0 }
  })())
  const lastSeenHbKeyRef = useRef<string>((() => {
    try { return localStorage.getItem('rto_pen_last_seen_hb') || '' } catch { return '' }
  })())
  function rememberHbKey(key: string) {
    lastHbKeyRef.current = key
    try { localStorage.setItem('rto_pen_hb_key', key) } catch {}
  }
  // ---- Load penalties + heartbeat (id = 3)
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const now = new Date()
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

      const query = supabase
        .from('penaltiesdata')
        .select('*')
        .eq('penalty_date', today)
        .order('created_at', { ascending: false })

      const [pen, hb] = await Promise.all([
        query,
        supabase.from('system_heartbeat').select('status, message, updated_at').eq('id', 3).maybeSingle(),
      ])
      if (pen.error) throw pen.error
      if (hb.error) throw hb.error

    const rows = pen.data ?? []
    setPenalties(rows)
    // ✅ PILL TIME = fetched_at max (DB ka sacha last-data-update time)
    //    Data same → fetched_at same → pill STATIC (koi jump nahi)
    let maxT = 0
    for (const r of rows) {
      const t = r.fetched_at ? new Date(r.fetched_at).getTime() : 0
      if (t > maxT) maxT = t
    }
    if (maxT > 0) {
      const d = new Date(maxT)
      setLastUpdated(d)   // ✅ pill hamesha DB time par (static jab tak data na badle)
      if (maxT !== lastUpdatedMsRef.current) {
        lastUpdatedMsRef.current = maxT
        try { localStorage.setItem('rto_pen_last_data_update', d.toISOString()) } catch {}
      }
      // ✅ Notification apne ALAG persisted marker se compare hoti hai:
      //    - Tab band tha aur data aya → mount par foran notify (pill wala SAME time)
      //    - Tab open hai → live notify
      //    - Dobara same data par spam nahi
      if (maxT !== lastNotifiedMsRef.current) {
        const hadPrev = lastNotifiedMsRef.current > 0
        lastNotifiedMsRef.current = maxT
        try { localStorage.setItem('rto_pen_last_notified_ms', String(maxT)) } catch {}
        if (hadPrev) pushNotification('success', 'Data successfully updated', d)
      }
    }

      const h = hb.data
      const hbTime = h?.updated_at ? new Date(h.updated_at).getTime() : 0
      const ageMs = hbTime ? Date.now() - hbTime : Infinity
      const status = String(h?.status ?? '').toLowerCase()
      const hbKey = h?.updated_at ? String(h.updated_at) : ''

      if (!h || ageMs > 120_000) {
        notifyError('Server Stopped')
      } else if (status === 'penalties_stopped') {
        if (hbKey && hbKey !== lastHbKeyRef.current) pushNotification('error', 'Server Stopped')
        if (hbKey) rememberHbKey(hbKey)
        setStatus('error')
      } else if (status === 'penalties_started') {
        if (hbKey && hbKey !== lastHbKeyRef.current) pushNotification('success', 'Server Started', hbTime ? new Date(hbTime) : undefined)
        if (hbKey) rememberHbKey(hbKey)
        setStatus('live')
      } else if (status === 'penalties_data_updated') {
        // ✅ Pill + notification upar fetched_at-change se handle hoti hai —
        //    heartbeat yahan SIRF green dot (LIVE) ke liye hai
        if (hbKey) rememberHbKey(hbKey)
        setStatus('live')
      } else if (status === 'penalties_error') {
        if (hbKey) rememberHbKey(hbKey)
        notifyError('Error: Portal Issue')
      } else {
        if (hbKey) rememberHbKey(hbKey)
        if (statusRef.current === 'error') setStatus('live')
      }
    } catch (e) {
      console.error('Penalties load error:', e)
      notifyError('Error: Portal Issue')
    } finally {
      if (!silent) setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    load(false)
    const t = setInterval(() => load(true), 15_000)
    return () => clearInterval(t)
  }, [load])

  // ✅ Doosre tabs mein bhi bell + pill LIVE sync (same browser, storage event sirf doosre tabs mein chalta hai)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'rto_pen_latest_notification' && e.newValue) {
        try {
          const item = JSON.parse(e.newValue)
          if (item && item.message) {
            setNotifications([item])
            setUnread(item.unread ? 1 : 0)
          }
        } catch {}
      }
      if (e.key === 'rto_pen_last_notified_ms' && e.newValue) {
        lastNotifiedMsRef.current = Number(e.newValue) || lastNotifiedMsRef.current
      }
      if (e.key === 'rto_pen_last_data_update' && e.newValue) {
        const d = new Date(e.newValue)
        if (!isNaN(d.getTime())) {
          setLastUpdated(d)
          lastUpdatedMsRef.current = d.getTime()
        }
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- Sliding pill (header tabs)
  const navRef = useRef<HTMLDivElement>(null)
  const [slider, setSlider] = useState({ left: 0, width: 0 })
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    const update = () => {
      if (!navRef.current) return
      const activeBtn = navRef.current.querySelector('[data-active="true"]') as HTMLElement
      if (activeBtn) setSlider({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth })
    }
    update()
    const t = setTimeout(update, 100)
    window.addEventListener('resize', update)
    return () => {
      clearTimeout(t)
      window.removeEventListener('resize', update)
    }
  }, [view])

  const tabs: { key: View; label: string }[] = [
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'list', label: 'Penalties' },
    { key: 'fmo', label: 'FMO Statistics' },
  ]

// ---- Office-wise FMO assignments (Supabase se) — REALTIME
const [fmoAssignments, setFmoAssignments] = useState<{ fmo_name: string; hnd_office: boolean; faqirwali_office: boolean }[]>([])
useEffect(() => {
  let alive = true
  async function loadAssignments() {
    const { data } = await supabase
      .from('fmo_office_assignments')
      .select('fmo_name, hnd_office, faqirwali_office')
    if (alive) setFmoAssignments(data || [])
  }
  loadAssignments()
  const channel = supabase
    .channel('dashboard-fmo-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'fmo_office_assignments' },
      () => { loadAssignments() }
    )
    .subscribe()
  return () => {
    alive = false
    supabase.removeChannel(channel)
  }
}, [])

  // ✅ 1. Employee ki allowed offices check karein
  const allowedOffices = useMemo(() => {
    if (!permissions) return ['hnd', 'faqirwali']
    const offices = []
    if (permissions.penalties_hnd) offices.push('hnd')
    if (permissions.penalties_faqirwali) offices.push('faqirwali')
    return offices
  }, [permissions])

  // ✅ 2. Penalties ko filter karein
  const filteredPenalties = useMemo(() => {
    if (allowedOffices.length === 2) return penalties
    return penalties.filter(p => {
      const addedByName = (p.added_by || '').trim().toLowerCase()
      const fmo = fmoAssignments.find(f => f.fmo_name.trim().toLowerCase() === addedByName)
      if (!fmo) return false
      if (allowedOffices.includes('hnd') && fmo.hnd_office) return true
      if (allowedOffices.includes('faqirwali') && fmo.faqirwali_office) return true
      return false
    })
  }, [penalties, fmoAssignments, allowedOffices])

  // ✅ 3. Office-wise penalties filters
  const hndFmos = useMemo(() =>
    new Set(fmoAssignments.filter(f => f.hnd_office).map(f => f.fmo_name)),
  [fmoAssignments])

  const faqirwaliFmos = useMemo(() =>
    new Set(fmoAssignments.filter(f => f.faqirwali_office).map(f => f.fmo_name)),
  [fmoAssignments])

  const hndPenalties = useMemo(() =>
    filteredPenalties.filter(p => hndFmos.has(p.added_by)),
  [filteredPenalties, hndFmos])

  const faqirwaliPenalties = useMemo(() =>
    filteredPenalties.filter(p => faqirwaliFmos.has(p.added_by)),
  [filteredPenalties, faqirwaliFmos])

  // ✅ 4. Dashboard stats
  const resolvedCount = filteredPenalties.filter(p => /resolved|closed/i.test(String(p.status || ''))).length
  const unresolvedCount = filteredPenalties.length - resolvedCount
  const fmoImposedCount = filteredPenalties.filter(p => isYes(p.penalty_imposed)).length
  const tmImposedCount = filteredPenalties.filter(p => isYes(p.tm_imposed)).length

  const hndResolved = hndPenalties.filter(p => /resolved|closed/i.test(String(p.status || ''))).length
  const hndUnresolved = hndPenalties.length - hndResolved
  const hndFmoImposed = hndPenalties.filter(p => isYes(p.penalty_imposed)).length
  const hndTmImposed = hndPenalties.filter(p => isYes(p.tm_imposed)).length

  // ✅ First Imposed Time: HND ki UNRESOLVED penalties mein se jis ka deadline (Created + TAT) sab se pehle
  //    ⚠️ TAT = 0 (ya missing/NaN) wali penalties IGNORE — sirf TAT > 0 consider hoti hain
  const lastImposedInfo = useMemo(() => {
    let earliest: Date | null = null
    for (const p of hndPenalties) {
      const st = String(p.status || '').toLowerCase()
      if (/resolved|closed|finalized/.test(st)) continue          // sirf unresolved penalties
      const tat = Number(p.tat)
      if (!isFinite(tat) || tat <= 0) continue                    // ✅ TAT 0 ignore — sirf 0 se upar value
      const raw = String(p.created_at ?? '').trim()
      if (!raw) continue
      const created = parseLocal(raw)
      if (isNaN(created.getTime())) continue
      const deadline = new Date(created.getTime() + tat * 3_600_000)   // Created + TAT hours
      if (!earliest || deadline.getTime() < earliest.getTime()) earliest = deadline
    }
    return earliest
  }, [hndPenalties])
  const lastImposedOverdue = lastImposedInfo ? lastImposedInfo.getTime() < Date.now() : false

  // ✅ First Imposed Time: FaqirWali ki UNRESOLVED penalties mein se jis ka deadline (Created + TAT) sab se pehle
  const lastImposedInfoFaqirwali = useMemo(() => {
    let earliest: Date | null = null
    for (const p of faqirwaliPenalties) {
      const st = String(p.status || '').toLowerCase()
      if (/resolved|closed|finalized/.test(st)) continue
      const tat = Number(p.tat)
      if (!isFinite(tat) || tat <= 0) continue
      const raw = String(p.created_at ?? '').trim()
      if (!raw) continue
      const created = parseLocal(raw)
      if (isNaN(created.getTime())) continue
      const deadline = new Date(created.getTime() + tat * 3_600_000)
      if (!earliest || deadline.getTime() < earliest.getTime()) earliest = deadline
    }
    return earliest
  }, [faqirwaliPenalties])
  const lastImposedOverdueFaqirwali = lastImposedInfoFaqirwali ? lastImposedInfoFaqirwali.getTime() < Date.now() : false

  const faqirwaliResolved = faqirwaliPenalties.filter(p => /resolved|closed/i.test(String(p.status || ''))).length
  const faqirwaliUnresolved = faqirwaliPenalties.length - faqirwaliResolved
  const faqirwaliFmoImposed = faqirwaliPenalties.filter(p => isYes(p.penalty_imposed)).length
  const faqirwaliTmImposed = faqirwaliPenalties.filter(p => isYes(p.tm_imposed)).length

  // ✅ Overall Penalty Sub Type × FMO matrix
  const subTypeFmoMatrix = useMemo(() => {
  const fmoTotals = new Map<string, number>()
  const subTotals = new Map<string, number>()
  const subUnresolved = new Map<string, number>()
  const cells = new Map<string, Map<string, number>>()
  for (const p of filteredPenalties) {
  const fmo = String(p.added_by || '').trim() || 'Unknown'
  const sub = String(p.penalty_sub_type || '').trim() || '—'
  fmoTotals.set(fmo, (fmoTotals.get(fmo) || 0) + 1)
  subTotals.set(sub, (subTotals.get(sub) || 0) + 1)
  if (!/resolved|closed/i.test(String(p.status || ''))) subUnresolved.set(sub, (subUnresolved.get(sub) || 0) + 1)
  let row = cells.get(sub)
  if (!row) { row = new Map(); cells.set(sub, row) }
  row.set(fmo, (row.get(fmo) || 0) + 1)
  }
  const fmos = [...fmoTotals.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
  const subs = [...subTotals.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s)
  return { fmos, subs, cells, fmoTotals, subTotals, subUnresolved }
  }, [filteredPenalties])

  const hndSubTypeFmoMatrix = useMemo(() => {
    const fmoTotals = new Map<string, number>()
    const subTotals = new Map<string, number>()
    const subUnresolved = new Map<string, number>()
    const cells = new Map<string, Map<string, number>>()
    for (const p of hndPenalties) {
      const fmo = String(p.added_by || '').trim() || 'Unknown'
      const sub = String(p.penalty_sub_type || '').trim() || '—'
      fmoTotals.set(fmo, (fmoTotals.get(fmo) || 0) + 1)
      subTotals.set(sub, (subTotals.get(sub) || 0) + 1)
      if (!/resolved|closed/i.test(String(p.status || ''))) subUnresolved.set(sub, (subUnresolved.get(sub) || 0) + 1)
      let row = cells.get(sub)
      if (!row) { row = new Map(); cells.set(sub, row) }
      row.set(fmo, (row.get(fmo) || 0) + 1)
      }
      const fmos = [...fmoTotals.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
      const subs = [...subTotals.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s)
      return { fmos, subs, cells, fmoTotals, subTotals, subUnresolved }
      }, [hndPenalties])

    const faqirwaliSubTypeFmoMatrix = useMemo(() => {
      const fmoTotals = new Map<string, number>()
      const subTotals = new Map<string, number>()
      const subUnresolved = new Map<string, number>()
      const cells = new Map<string, Map<string, number>>()
      for (const p of faqirwaliPenalties) {
      const fmo = String(p.added_by || '').trim() || 'Unknown'
      const sub = String(p.penalty_sub_type || '').trim() || '—'
      fmoTotals.set(fmo, (fmoTotals.get(fmo) || 0) + 1)
      subTotals.set(sub, (subTotals.get(sub) || 0) + 1)
      if (!/resolved|closed/i.test(String(p.status || ''))) subUnresolved.set(sub, (subUnresolved.get(sub) || 0) + 1)
      let row = cells.get(sub)
      if (!row) { row = new Map(); cells.set(sub, row) }
      row.set(fmo, (row.get(fmo) || 0) + 1)
      }
      const fmos = [...fmoTotals.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
      const subs = [...subTotals.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s)
      return { fmos, subs, cells, fmoTotals, subTotals, subUnresolved }
      }, [faqirwaliPenalties])

  // ✅ Supervisors (assigned_supervisors) — UC/Ward se penalty stats
  const [supervisors, setSupervisors] = useState<{ name: string; uc_ward: string }[]>([])
  useEffect(() => {
    async function loadSupervisors() {
      const { data } = await supabase.from('assigned_supervisors').select('name, uc_ward')
      setSupervisors((data || []) as { name: string; uc_ward: string }[])
    }
    loadSupervisors()
  }, [])

  // ✅ Supervisor-wise stats — filteredPenalties (office-filtered) se, taake single-office scene barqarar rahe
  const supervisorStats = useMemo(() => {
    const norm = (s: any) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    const key = (s: any) => {
      const t = norm(s)
      const m = t.match(/\buc\s*[0-9]+[a-z]?\b/) || t.match(/\bward\s*[0-9]+[a-z]?\b/) || t.match(/\bchak\s*[0-9]+[a-z]?\b/)
      return m ? m[0].replace(/\s+/g, ' ') : t
    }
    const agg = new Map<string, { total: number; resolved: number; unresolved: number }>()
    for (const p of filteredPenalties) {
      const k = key(p.uc_ward)
      if (!k) continue
      const a = agg.get(k) || { total: 0, resolved: 0, unresolved: 0 }
      a.total += 1
      if (/resolved|closed/i.test(String(p.status || ''))) a.resolved += 1
      else a.unresolved += 1
      agg.set(k, a)
    }
    return supervisors
      .map(s => ({ name: s.name, uc_ward: s.uc_ward, ...(agg.get(key(s.uc_ward)) || { total: 0, resolved: 0, unresolved: 0 }) }))
      .filter(s => s.total > 0)
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
  }, [supervisors, filteredPenalties])

  const cardCls = 'rounded-[24px] border border-emerald-400/25 bg-linear-to-b from-[#073b2d] to-[#021d17] shadow-[0_20px_60px_rgba(0,0,0,0.3)]'

  return (
    <div className="min-h-dvh overflow-x-clip bg-[#021b16] text-white">
      {/* ===== Top Navbar ===== */}
      <header className="fixed top-0 left-0 right-0 z-40 pointer-events-none">
        <div className="pointer-events-none bg-[#021b16] border-b border-white/10 md:border-b-0 shadow-[0_6px_24px_rgba(0,0,0,0.45)] md:shadow-none">
        <div className="relative flex items-center px-3 sm:px-6 py-2 sm:py-3 pointer-events-auto md:pointer-events-none">
          <div className="flex-1 flex justify-start pointer-events-auto">
            <button
              onClick={() => {
                resetMonitoringTabs()
                onHomeClick?.()
                navigate('/home')
              }}
              aria-label="Back to Home"
              className="relative flex items-center gap-2 rounded-full border border-emerald-400/40 bg-[#021b16]/60 px-4 py-2.5 text-xs sm:text-sm font-bold text-emerald-200 transition-all duration-300 hover:bg-emerald-500/15 hover:shadow-[0_0_25px_rgba(0,255,170,0.25)]"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span className="hidden sm:inline">Home</span>
            </button>
          </div>

          <div className="relative pointer-events-auto">
            {/* ✅ Mobile LIVE pill — header row ke ANDAR, Home aur Bell ke center mein (sirf mobile) */}
            {lastUpdated && (
              <div className="md:hidden flex items-center gap-[3px] rounded-full border border-emerald-400/40 bg-[#021b16] px-1.5 py-[2px] pointer-events-none">
                {serverStatus === 'live' ? (
                  <span className="relative flex h-1 w-1">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                    <span className="relative inline-flex h-1 w-1 rounded-full bg-emerald-400 shadow-[0_0_4px_rgba(52,211,153,0.9)]" />
                  </span>
                ) : (
                  <span className="relative flex h-1 w-1">
                    <span className="relative inline-flex h-1 w-1 rounded-full bg-red-500 shadow-[0_0_4px_rgba(239,68,68,0.9)] animate-pulse" />
                  </span>
                )}
                <span className={`text-[5px] font-bold tracking-[0.06em] ${serverStatus === 'live' ? 'text-emerald-300' : 'text-red-300'}`}>
                  {serverStatus === 'live' ? 'LIVE' : 'ERROR'}
                </span>
                <div className="h-1.5 w-px bg-white/15" />
                <span className="text-[5px] font-bold tracking-[0.04em] text-white/45 whitespace-nowrap">LAST UPDATED</span>
                <span className={`text-[6px] font-bold bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] whitespace-nowrap ${
                  serverStatus === 'live'
                    ? 'bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)]'
                    : 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]'
                }`}>
                  {lastUpdated.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
                </span>
              </div>
            )}
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                <div className="fixed right-3 top-16 z-40 w-56 rounded-2xl border border-white/10 bg-[#071b15] shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-white/10 text-xs font-bold tracking-widest text-white/70">NAVIGATION</div>
                  {tabs.map(t => (
                    <button
                      key={t.key}
                      onClick={() => { setView(t.key); setMenuOpen(false) }}
                      className={`w-full text-left px-4 py-3 text-sm font-semibold transition-colors ${
                        view === t.key ? 'bg-emerald-500/15 text-emerald-300' : 'text-white/70 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            <nav
              ref={navRef}
              className="hidden md:flex relative items-center gap-1.5 sm:gap-2 rounded-full border border-transparent bg-[#071b15]/90 backdrop-blur-md px-2 py-1.5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12),0_12px_35px_rgba(0,0,0,0.6)]"
            >
              <div
                className="absolute top-1.5 bottom-1.5 rounded-full bg-linear-to-r from-[#00764c] to-[#058962] shadow-[0_0_15px_rgba(0,255,170,0.15)] transition-all duration-300 ease-out pointer-events-none"
                style={{ left: slider.left, width: slider.width }}
              />
              {tabs.map(t => (
                <button
                  key={t.key}
                  data-active={view === t.key}
                  onClick={() => setView(t.key)}
                  className={`relative z-10 px-2.5 sm:px-5 py-2 rounded-full text-[11px] sm:text-sm font-bold tracking-wide transition-all duration-300 whitespace-nowrap ${
                    view === t.key
                      ? 'text-white drop-shadow-[0_0_6px_rgba(167,243,208,0.4)]'
                      : 'text-white/60 hover:text-emerald-200 hover:drop-shadow-[0_0_4px_rgba(167,243,208,0.2)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex-1 flex justify-end items-center gap-2.5 pr-1 sm:pr-3 pointer-events-auto">
            {lastUpdated && (
              <div className="relative hidden lg:flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-[#021b16]/60 px-3 py-1.5">
                {serverStatus === 'live' ? (
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                  </span>
                ) : (
                  <span className="relative flex h-2 w-2">
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.9)] animate-pulse" />
                  </span>
                )}
                <span className={`text-[8px] font-bold tracking-[0.14em] ${serverStatus === 'live' ? 'text-emerald-300' : 'text-red-300'}`}>
                  {serverStatus === 'live' ? 'LIVE' : 'ERROR'}
                </span>
                <div className="h-2.5 w-px bg-white/15" />
                <span className="text-[8px] font-bold tracking-[0.14em] text-white/45">LAST UPDATED</span>
                <span className="text-[9px] font-bold bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] whitespace-nowrap">
                  {`${String(lastUpdated.getDate()).padStart(2, '0')}-${String(lastUpdated.getMonth() + 1).padStart(2, '0')}-${lastUpdated.getFullYear()} — ${lastUpdated.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}`}
                </span>
              </div>
            )}

            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen(v => !v)
                  setUnread(0)
                  try {
                    const saved = localStorage.getItem('rto_pen_latest_notification')
                    if (saved) {
                      const item = JSON.parse(saved)
                      item.unread = false
                      localStorage.setItem('rto_pen_latest_notification', JSON.stringify(item))
                    }
                  } catch {}
                }}
                aria-label="Notifications"
                className="relative flex items-center justify-center rounded-full border border-emerald-400/40 bg-[#021b16]/60 p-2.5 text-emerald-200 hover:text-white transition"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {unread > 0 && <span className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.9)]" />}
              </button>

              {popup && (
                <div className={`absolute right-0 top-full mt-2 z-50 px-3 py-2 rounded-xl border text-[11px] font-semibold shadow-[0_10px_30px_rgba(0,0,0,0.4)] whitespace-nowrap ${
                  popup.type === 'success' ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300' : 'bg-red-500/15 border-red-400/40 text-red-300'
                }`}>
                  {popup.type === 'success' ? '✓ ' : '⚠ '}{popup.message}
                </div>
              )}

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-2xl border border-white/10 bg-[#071b15] shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-white/10 text-xs font-bold tracking-widest text-white/70">NOTIFICATIONS</div>
                    <div className="max-h-64 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-white/40">No notifications yet</div>
                      ) : (
                        notifications.map(n => (
                          <div key={n.id} className="px-4 py-2.5 flex items-start gap-2.5">
                            <span className={`mt-0.5 text-xs font-bold ${n.type === 'success' ? 'text-emerald-300' : 'text-red-300'}`}>
                              {n.type === 'success' ? '✓' : '⚠'}
                            </span>
                            <div>
                              <div className="text-[11px] text-white/85">{n.message}</div>
                              <div className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                                n.type === 'success' ? 'border-emerald-400/30 bg-emerald-500/10' : 'border-red-400/30 bg-red-500/10'
                              }`}>
                                <svg className={`h-3 w-3 ${n.type === 'success' ? 'text-emerald-300' : 'text-red-300'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <circle cx="12" cy="12" r="10" />
                                  <polyline points="12 6 12 12 16 14" />
                                </svg>
                                <span className={`text-[10px] font-bold bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] ${
                                  n.type === 'success'
                                    ? 'bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)]'
                                    : 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]'
                                }`}>
                                  {n.time}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="Menu"
              className="md:hidden relative flex items-center justify-center rounded-full border border-transparent bg-[#071b15]/80 p-2.5 text-white/70 hover:text-white transition"
            >
              {menuOpen ? (
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              ) : (
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* ✅ Tablet (md–lg): LIVE pill — alag row; mobile par ye row ab nahi dikhe gi */}
        {lastUpdated && (
        <div className="hidden md:flex lg:hidden justify-center pb-1.5 pointer-events-none">
          <div className="flex items-center gap-1 rounded-full border border-emerald-400/40 bg-[#021b16] px-2 py-[3px]">
            {serverStatus === 'live' ? (
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" />
              </span>
            ) : (
              <span className="relative flex h-1.5 w-1.5">
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.9)] animate-pulse" />
              </span>
            )}
            <span className={`text-[7px] font-bold tracking-[0.1em] ${serverStatus === 'live' ? 'text-emerald-300' : 'text-red-300'}`}>
              {serverStatus === 'live' ? 'LIVE' : 'ERROR'}
            </span>
            <div className="h-2 w-px bg-white/15" />
            <span className="text-[7px] font-bold tracking-[0.08em] text-white/45">LAST UPDATED</span>
            <span className={`text-[8px] font-bold bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] whitespace-nowrap ${
              serverStatus === 'live'
                ? 'bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)]'
                : 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]'
            }`}>
              {lastUpdated.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
            </span>
          </div>
          </div>
        )}
        </div>
      </header>

      {/* ===== Content ===== */}
      <main className="px-4 sm:px-6 max-w-[1750px] mx-auto flex flex-col gap-6 pt-24 md:pt-32 lg:pt-24 pb-6">
        {view === 'dashboard' && (
          <div className="flex flex-col gap-4">
            {/* ✅ No Access Message */}
            {permissions && permissions.penalties && allowedOffices.length === 0 ? (
              <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
                <div className="bg-red-500/10 border border-red-400/40 rounded-2xl p-8 max-w-md shadow-[0_20px_60px_rgba(0,0,0,0.3)]">
                  <svg className="h-12 w-12 text-red-400 mx-auto mb-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <h2 className="text-xl font-extrabold text-red-300 mb-2">Access Restricted</h2>
                  <p className="text-white/70 text-sm">Currently no access to any office. Please contact the admin.</p>
                </div>
              </div>
            ) : (
              <>
                {/* ✅ Center heading */}
                <div className="flex flex-col items-center -mb-1">
                  <h1 className="text-center text-lg sm:text-xl md:text-2xl font-extrabold tracking-tight leading-none whitespace-nowrap">
                    <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Penalties </span>
                    <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Dashboard</span>
                  </h1>
                  <p className="mt-1.5 sm:mt-2 text-center text-[10px] sm:text-xs font-semibold tracking-[0.08em] text-white/40 whitespace-nowrap">
                    Live Monitoring - <span className="text-[8px] sm:text-[10px] mx-0.5 opacity-70"></span> {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </p>
                </div>

                {/* ✅ OVERALL STATS (Sirf Admin ya dono offices walon ke liye) */}
                {allowedOffices.length === 2 && (
                  <>
                    {/* ROW 1: Overall Stats + Graphs */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-stretch">
                      {/* Overall Stats Card */}
                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 3v18h18" />
                              <path d="M18.7 8l-5.1 5.2-2.8-2.7L7 14.3" />
                            </svg>
                          </span>
                          <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Overall Penalties </span>
                          <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Statistics</span>
                        </h2>
                        <div className="flex flex-col gap-1.5 sm:gap-2">
                          {[
                            { label: 'Total Penalties', value: loading && !penalties.length ? '—' : penalties.length, border: 'border-amber-400/25', bg: 'bg-amber-500/10', grad: 'bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)]' },
                            { label: 'Resolved', value: resolvedCount, border: 'border-emerald-400/25', bg: 'bg-emerald-500/10', grad: 'bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)]' },
                            { label: 'Un Resolved', value: unresolvedCount, border: 'border-red-400/25', bg: 'bg-red-500/10', grad: 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]' },
                            { label: 'FMO Imposed', value: fmoImposedCount, border: 'border-sky-400/25', bg: 'bg-sky-500/10', grad: 'bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)]' },
                            { label: 'TM Imposed', value: tmImposedCount, border: 'border-purple-400/25', bg: 'bg-purple-500/10', grad: 'bg-[linear-gradient(180deg,#a855f7,#c084fc,#d8b4fe,#c084fc,#a855f7)]' },
                          ].map(row => (
                            <div key={row.label} className={`flex items-center justify-between gap-2 sm:gap-3 rounded-lg sm:rounded-xl border ${row.border} ${row.bg} px-2.5 sm:px-4 py-2 sm:py-3`}>
                              <span className="text-[10px] sm:text-xs md:text-sm font-semibold text-white/70">{row.label}</span>
                              <span className={`text-base sm:text-xl md:text-2xl font-extrabold ${row.grad} bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]`}>
                                {row.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Overall Rings Card */}
                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col items-center justify-center gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3 w-full">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 2 2 7l10 5 10-5-10-5z" />
                              <path d="m2 17 10 5 10-5" />
                              <path d="m2 12 10 5 10-5" />
                            </svg>
                          </span>
                          <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Overall Penalties </span>
                          <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Graphs</span>
                        </h2>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-6 sm:gap-y-6 md:gap-x-8 md:gap-y-8 place-items-center w-full">
                          <RingChart label="Resolved" value={resolvedCount} percent={penalties.length ? (resolvedCount / penalties.length) * 100 : 0} color="#34d399" />
                          <RingChart label="Un Resolved" value={unresolvedCount} percent={penalties.length ? (unresolvedCount / penalties.length) * 100 : 0} color="#f87171" />
                          <RingChart label="FMO Imposed" value={fmoImposedCount} percent={penalties.length ? (fmoImposedCount / penalties.length) * 100 : 0} color="#38bdf8" />
                          <RingChart label="TM Imposed" value={tmImposedCount} percent={penalties.length ? (tmImposedCount / penalties.length) * 100 : 0} color="#c084fc" />
                        </div>
                      </div>
                    </div>

                    {/* ROW 2: Overall Penalty Sub Types */}
                    <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                      <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                        <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
                          <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 2 2 7l10 5 10-5-10-5z" />
                            <path d="m2 17 10 5 10-5" />
                            <path d="m2 12 10 5 10-5" />
                          </svg>
                        </span>
                        <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Overall Penalty Sub Types </span>
                        <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Statistics</span>
                      </h2>
                      {subTypeFmoMatrix.subs.length === 0 ? (
                        <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-xs text-white/40">
                          {loading ? 'Loading sub type data…' : 'No sub type data available'}
                        </div>
                      ) : (
                        <div className="rounded-xl border border-white/10 overflow-hidden">
                          {/* ✅ Mobile horizontal scroll wrapper */}
                          <div className="overflow-x-auto [-ms-overflow-style:none] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-emerald-500/30 [&::-webkit-scrollbar-thumb]:rounded-full">
                            <table className="min-w-[500px] w-full table-fixed text-[8px] sm:text-[10px] md:text-xs">
                              <thead>
                                <tr className="text-left font-bold tracking-wider text-emerald-200/90 bg-[#0a4038] border-b border-emerald-400/20">
                                  <th className="w-[18%] sm:w-[20%] px-1.5 sm:px-2 py-2 sm:py-3 uppercase whitespace-nowrap">Sub Type</th>
                                  {subTypeFmoMatrix.fmos.map(f => (
                                    <th key={f} title={titleCase(f)} className="px-1 sm:px-2 py-2 sm:py-3 text-center border-l border-white/10">
                                      <span className="block leading-tight break-words md:[overflow-wrap:normal] text-[6px] lg:text-[7px] xl:text-[8px] 2xl:text-[10px]">{titleCase(f)}</span>
                                    </th>
                                  ))}
                                  <th className="w-[10%] sm:w-[8%] px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40 uppercase text-emerald-300 whitespace-nowrap">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {subTypeFmoMatrix.subs.map((s, i) => {
                                  const rowTotal = subTypeFmoMatrix.fmos.reduce((sum, f) => sum + (subTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                                  return (
                                    <tr key={s} className="border-b border-white/10 last:border-0 hover:bg-white/5 transition">
                                      <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 font-semibold text-white/85 break-words">
                                        <span className="text-white/40 font-bold">{i + 1}.</span> {s}
                                      </td>
                                      {subTypeFmoMatrix.fmos.map(f => {
                                        const c = subTypeFmoMatrix.cells.get(s)?.get(f) || 0
                                        return (
                                          <td key={f} className="px-1 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-white/10">
                                            {c > 0 ? <span className="font-bold text-emerald-300">{c}</span> : <span className="text-white/30 font-bold">-</span>}
                                          </td>
                                        )
                                      })}
                                      <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-emerald-400/40">
                                        <span className="font-extrabold text-amber-300">{rowTotal}</span>
                                      </td>
                                    </tr>
                                  )
                                })}
                                <tr className="bg-[#0a4038]/60 border-t-2 border-emerald-400/40 font-bold">
                                  <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-emerald-300 uppercase tracking-wider whitespace-nowrap">Total</td>
                                  {subTypeFmoMatrix.fmos.map(f => {
                                    const colTotal = subTypeFmoMatrix.subs.reduce((sum, s) => sum + (subTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                                    return (
                                      <td key={f} className="px-1 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                                        <span className="font-extrabold text-amber-300">{colTotal}</span>
                                      </td>
                                    )
                                  })}
                                  <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                                    <span className="font-extrabold text-emerald-300">{penalties.length}</span>
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* ✅ Office toggle buttons — Overall Penalty Sub Types card kay foran neeche */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                      <button
                        type="button"
                        onClick={() => setShowHnd(v => !v)}
                        className={`${cardCls} group relative flex flex-col items-center gap-2 p-4 sm:p-5 transition hover:shadow-[0_0_35px_rgba(56,189,248,0.15)]`}
                      >
                        <span className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-300">
                          <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                            <polyline points="9 22 9 12 15 12 15 22" />
                          </svg>
                        </span>
                        <span className="text-sm sm:text-base lg:text-lg font-extrabold bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">
                          HND Office Penalties Statistics
                        </span>
                        {/* ✅ Button kay neeche border arrow (notch) — open hone par ulta ho jata hai */}
                        <span className={`absolute -bottom-[9px] left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-b border-r border-emerald-400/25 bg-[#021d17] transition-transform duration-300 ${showHnd ? 'rotate-[225deg]' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowFaq(v => !v)}
                        className={`${cardCls} group relative flex flex-col items-center gap-2 p-4 sm:p-5 transition hover:shadow-[0_0_35px_rgba(168,85,247,0.15)]`}
                      >
                        <span className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-purple-400/30 bg-purple-500/10 text-purple-300">
                          <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                            <polyline points="9 22 9 12 15 12 15 22" />
                          </svg>
                        </span>
                        <span className="text-sm sm:text-base lg:text-lg font-extrabold bg-[linear-gradient(180deg,#a855f7,#c084fc,#d8b4fe,#c084fc,#a855f7)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">
                          FaqirWali Office Penalties Statistics
                        </span>
                        {/* ✅ Button kay neeche border arrow (notch) */}
                        <span className={`absolute -bottom-[9px] left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 border-b border-r border-emerald-400/25 bg-[#021d17] transition-transform duration-300 ${showFaq ? 'rotate-[225deg]' : ''}`} />
                      </button>
                    </div>

                    {/* ROW 3: HND Office - Stats + Graphs (default HIDDEN — HND button se open) */}
                    {showHnd && (
                    <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                              <polyline points="9 22 9 12 15 12 15 22" />
                            </svg>
                          </span>
                          <span className="bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">HND Office Penalties Statistics</span>
                        </h2>
                        <div className="flex flex-col gap-1.5 sm:gap-2">
                          {[
                            { label: 'Total Penalties', value: loading ? '—' : hndPenalties.length, border: 'border-amber-400/25', bg: 'bg-amber-500/10', grad: 'bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)]' },
                            { label: 'Resolved', value: hndResolved, border: 'border-emerald-400/25', bg: 'bg-emerald-500/10', grad: 'bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)]' },
                            { label: 'Un Resolved', value: hndUnresolved, border: 'border-red-400/25', bg: 'bg-red-500/10', grad: 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]' },
                            { label: 'FMO Imposed', value: hndFmoImposed, border: 'border-sky-400/25', bg: 'bg-sky-500/10', grad: 'bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)]' },
                            { label: 'TM Imposed', value: hndTmImposed, border: 'border-purple-400/25', bg: 'bg-purple-500/10', grad: 'bg-[linear-gradient(180deg,#a855f7,#c084fc,#d8b4fe,#c084fc,#a855f7)]' },
                          ].map(row => (
                            <div key={row.label} className={`flex items-center justify-between gap-2 sm:gap-3 rounded-lg sm:rounded-xl border ${row.border} ${row.bg} px-2.5 sm:px-4 py-2 sm:py-3`}>
                              <span className="text-[10px] sm:text-xs md:text-sm font-semibold text-white/70">{row.label}</span>
                              <span className={`text-base sm:text-xl md:text-2xl font-extrabold ${row.grad} bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]`}>{row.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col items-center justify-center gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3 w-full">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 2 2 7l10 5 10-5-10-5z" />
                              <path d="m2 17 10 5 10-5" />
                              <path d="m2 12 10 5 10-5" />
                            </svg>
                          </span>
                          <span className="bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">HND Office Penalties Graphs</span>
                        </h2>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-6 sm:gap-y-6 md:gap-x-8 md:gap-y-8 place-items-center w-full">
                          <RingChart label="Resolved" value={hndResolved} percent={hndPenalties.length ? (hndResolved / hndPenalties.length) * 100 : 0} color="#34d399" />
                          <RingChart label="Un Resolved" value={hndUnresolved} percent={hndPenalties.length ? (hndUnresolved / hndPenalties.length) * 100 : 0} color="#f87171" />
                          <RingChart label="FMO Imposed" value={hndFmoImposed} percent={hndPenalties.length ? (hndFmoImposed / hndPenalties.length) * 100 : 0} color="#38bdf8" />
                          <RingChart label="TM Imposed" value={hndTmImposed} percent={hndPenalties.length ? (hndTmImposed / hndPenalties.length) * 100 : 0} color="#c084fc" />
                        </div>
                      </div>
                    </div>

                    {/* ROW 4: HND Office Penalty Types */}
                    <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                      <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                        <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
                          <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 2 2 7l10 5 10-5-10-5z" />
                            <path d="m2 17 10 5 10-5" />
                            <path d="m2 12 10 5 10-5" />
                          </svg>
                        </span>
                        <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">HND Office Penalty Types </span>
                        <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Statistics</span>
                      </h2>
                      {hndSubTypeFmoMatrix.subs.length === 0 ? (
                        <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-xs text-white/40">{loading ? 'Loading…' : 'No data available'}</div>
                      ) : (
                        <div className="rounded-xl border border-white/10 overflow-hidden">
                          {/* ✅ Mobile horizontal scroll wrapper */}
                          <div className="overflow-x-auto [-ms-overflow-style:none] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-emerald-500/30 [&::-webkit-scrollbar-thumb]:rounded-full">
                            <table className="min-w-[500px] w-full table-fixed text-[8px] sm:text-[10px] md:text-xs">
                              <thead>
                                <tr className="text-left font-bold tracking-wider text-emerald-200/90 bg-[#0a4038] border-b border-emerald-400/20">
                                  <th className="w-[18%] sm:w-[20%] px-1.5 sm:px-2 py-2 sm:py-3 uppercase whitespace-nowrap">Sub Type</th>
                                  {hndSubTypeFmoMatrix.fmos.map(f => (
                                    <th key={f} title={titleCase(f)} className="px-0.5 sm:px-1 py-2 sm:py-3 text-center border-l border-white/10 align-top">
                                      <span className="block leading-tight break-words md:[overflow-wrap:normal] text-[6px] lg:text-[7px] xl:text-[8px] 2xl:text-[10px]">{titleCase(f)}</span>
                                    </th>
                                  ))}
                                <th className="w-[10%] sm:w-[8%] px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40 uppercase text-emerald-300 whitespace-nowrap">Total</th>
                                <th className="w-[10%] sm:w-[8%] px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-red-400/40 uppercase text-red-300 whitespace-nowrap">Unresolved</th>
                                </tr>
                                </thead>
                                <tbody>
                                {hndSubTypeFmoMatrix.subs.map((s, i) => {
                                  const rowTotal = hndSubTypeFmoMatrix.fmos.reduce((sum, f) => sum + (hndSubTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                                  return (
                                    <tr key={s} className="border-b border-white/10 last:border-0 hover:bg-white/5 transition">
                                      <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 font-semibold text-white/85 break-words">
                                        <span className="text-white/40 font-bold">{i + 1}.</span> {s}
                                      </td>
                                      {hndSubTypeFmoMatrix.fmos.map(f => {
                                        const c = hndSubTypeFmoMatrix.cells.get(s)?.get(f) || 0
                                        return (
                                          <td key={f} className="px-1 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-white/10">
                                            {c > 0 ? <span className="font-bold text-emerald-300">{c}</span> : <span className="text-white/30 font-bold">-</span>}
                                          </td>
                                        )
                                      })}
                                    <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-emerald-400/40">
                                    <span className="font-extrabold text-amber-300">{rowTotal}</span>
                                    </td>
                                    <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-red-400/40">
                                    <span className="font-extrabold text-red-300">{hndSubTypeFmoMatrix.subUnresolved.get(s) || 0}</span>
                                    </td>
                                    </tr>
                                    )
                                    })}
                                    <tr className="bg-[#0a4038]/60 border-t-2 border-emerald-400/40 font-bold">
                                    <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-emerald-300 uppercase tracking-wider whitespace-nowrap">Total</td>
                                    {hndSubTypeFmoMatrix.fmos.map(f => {
                                    const colTotal = hndSubTypeFmoMatrix.subs.reduce((sum, s) => sum + (hndSubTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                                    return (
                                      <td key={f} className="px-1 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                                        <span className="font-extrabold text-amber-300">{colTotal}</span>
                                      </td>
                                    )
                                  })}
                              <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                              <span className="font-extrabold text-emerald-300">{hndPenalties.length}</span>
                              </td>
                              <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-red-400/40">
                              <span className="font-extrabold text-red-300">{hndSubTypeFmoMatrix.subs.reduce((sum, s) => sum + (hndSubTypeFmoMatrix.subUnresolved.get(s) || 0), 0)}</span>
                              </td>
                              </tr>
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* ✅ HND section ka close arrow — stats kay end par */}
                      <div className="flex justify-center -mt-2">
                        <button
                          type="button"
                          onClick={() => setShowHnd(false)}
                          aria-label="Close HND statistics"
                          className="flex h-9 w-16 items-center justify-center rounded-xl border border-sky-400/30 bg-[#04231c] text-sky-300 hover:bg-sky-500/15 hover:text-white transition"
                        >
                          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M18 15l-6-6-6 6" />
                          </svg>
                        </button>
                      </div>
                      </>
                      )}

                      {/* ROW 5: FaqirWali Office - Stats + Graphs (default HIDDEN — FaqirWali button se open) */}
                      {showFaq && (
                      <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-purple-400/30 bg-purple-500/10 text-purple-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                              <polyline points="9 22 9 12 15 12 15 22" />
                            </svg>
                          </span>
                          <span className="bg-[linear-gradient(180deg,#a855f7,#c084fc,#d8b4fe,#c084fc,#a855f7)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">FaqirWali Office Penalties Statistics</span>
                        </h2>
                        <div className="flex flex-col gap-1.5 sm:gap-2">
                          {[
                            { label: 'Total Penalties', value: loading ? '—' : faqirwaliPenalties.length, border: 'border-amber-400/25', bg: 'bg-amber-500/10', grad: 'bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)]' },
                            { label: 'Resolved', value: faqirwaliResolved, border: 'border-emerald-400/25', bg: 'bg-emerald-500/10', grad: 'bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)]' },
                            { label: 'Un Resolved', value: faqirwaliUnresolved, border: 'border-red-400/25', bg: 'bg-red-500/10', grad: 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]' },
                            { label: 'FMO Imposed', value: faqirwaliFmoImposed, border: 'border-sky-400/25', bg: 'bg-sky-500/10', grad: 'bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)]' },
                            { label: 'TM Imposed', value: faqirwaliTmImposed, border: 'border-purple-400/25', bg: 'bg-purple-500/10', grad: 'bg-[linear-gradient(180deg,#a855f7,#c084fc,#d8b4fe,#c084fc,#a855f7)]' },
                          ].map(row => (
                            <div key={row.label} className={`flex items-center justify-between gap-2 sm:gap-3 rounded-lg sm:rounded-xl border ${row.border} ${row.bg} px-2.5 sm:px-4 py-2 sm:py-3`}>
                              <span className="text-[10px] sm:text-xs md:text-sm font-semibold text-white/70">{row.label}</span>
                              <span className={`text-base sm:text-xl md:text-2xl font-extrabold ${row.grad} bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]`}>{row.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col items-center justify-center gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3 w-full">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-purple-400/30 bg-purple-500/10 text-purple-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 2 2 7l10 5 10-5-10-5z" />
                              <path d="m2 17 10 5 10-5" />
                              <path d="m2 12 10 5 10-5" />
                            </svg>
                          </span>
                          <span className="bg-[linear-gradient(180deg,#a855f7,#c084fc,#d8b4fe,#c084fc,#a855f7)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">FaqirWali Office Penalties Graphs</span>
                        </h2>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-6 sm:gap-y-6 md:gap-x-8 md:gap-y-8 place-items-center w-full">
                          <RingChart label="Resolved" value={faqirwaliResolved} percent={faqirwaliPenalties.length ? (faqirwaliResolved / faqirwaliPenalties.length) * 100 : 0} color="#34d399" />
                          <RingChart label="Un Resolved" value={faqirwaliUnresolved} percent={faqirwaliPenalties.length ? (faqirwaliUnresolved / faqirwaliPenalties.length) * 100 : 0} color="#f87171" />
                          <RingChart label="FMO Imposed" value={faqirwaliFmoImposed} percent={faqirwaliPenalties.length ? (faqirwaliFmoImposed / faqirwaliPenalties.length) * 100 : 0} color="#38bdf8" />
                          <RingChart label="TM Imposed" value={faqirwaliTmImposed} percent={faqirwaliPenalties.length ? (faqirwaliTmImposed / faqirwaliPenalties.length) * 100 : 0} color="#c084fc" />
                        </div>
                      </div>
                    </div>

                    {/* ROW 6: FaqirWali Office Penalty Types */}
                    <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                      <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                        <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
                          <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 2 2 7l10 5 10-5-10-5z" />
                            <path d="m2 17 10 5 10-5" />
                            <path d="m2 12 10 5 10-5" />
                          </svg>
                        </span>
                        <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">FaqirWali Office Penalty Types </span>
                        <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Statistics</span>
                      </h2>
                      {faqirwaliSubTypeFmoMatrix.subs.length === 0 ? (
                        <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-xs text-white/40">{loading ? 'Loading…' : 'No data available'}</div>
                      ) : (
                        <div className="rounded-xl border border-white/10 overflow-hidden">
                          {/* ✅ Mobile horizontal scroll wrapper */}
                          <div className="overflow-x-auto [-ms-overflow-style:none] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-emerald-500/30 [&::-webkit-scrollbar-thumb]:rounded-full">
                            <table className="min-w-[500px] w-full table-fixed text-[8px] sm:text-[10px] md:text-xs">
                              <thead>
                                <tr className="text-left font-bold tracking-wider text-emerald-200/90 bg-[#0a4038] border-b border-emerald-400/20">
                                  <th className="w-[18%] sm:w-[20%] px-1.5 sm:px-2 py-2 sm:py-3 uppercase whitespace-nowrap">Sub Type</th>
                                  {faqirwaliSubTypeFmoMatrix.fmos.map(f => (
                                    <th key={f} title={titleCase(f)} className="px-1 sm:px-2 py-2 sm:py-3 text-center border-l border-white/10">
                                      <span className="block leading-tight break-words md:[overflow-wrap:normal] text-[6px] lg:text-[7px] xl:text-[8px] 2xl:text-[10px]">{titleCase(f)}</span>
                                    </th>
                                  ))}
                                  <th className="w-[10%] sm:w-[8%] px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40 uppercase text-emerald-300 whitespace-nowrap">Total</th>
                                  <th className="w-[10%] sm:w-[8%] px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-red-400/40 uppercase text-red-300 whitespace-nowrap">Unresolved</th>
                                  </tr>
                                  </thead>
                                  <tbody>
                                  {faqirwaliSubTypeFmoMatrix.subs.map((s, i) => {
                                  const rowTotal = faqirwaliSubTypeFmoMatrix.fmos.reduce((sum, f) => sum + (faqirwaliSubTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                                  return (
                                    <tr key={s} className="border-b border-white/10 last:border-0 hover:bg-white/5 transition">
                                      <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 font-semibold text-white/85 break-words">
                                        <span className="text-white/40 font-bold">{i + 1}.</span> {s}
                                      </td>
                                      {faqirwaliSubTypeFmoMatrix.fmos.map(f => {
                                        const c = faqirwaliSubTypeFmoMatrix.cells.get(s)?.get(f) || 0
                                        return (
                                          <td key={f} className="px-1 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-white/10">
                                            {c > 0 ? <span className="font-bold text-emerald-300">{c}</span> : <span className="text-white/30 font-bold">-</span>}
                                          </td>
                                        )
                                      })}
                                    <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-emerald-400/40">
                                    <span className="font-extrabold text-amber-300">{rowTotal}</span>
                                    </td>
                                    <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-red-400/40">
                                    <span className="font-extrabold text-red-300">{faqirwaliSubTypeFmoMatrix.subUnresolved.get(s) || 0}</span>
                                    </td>
                                    </tr>
                                    )
                                    })}
                                    <tr className="bg-[#0a4038]/60 border-t-2 border-emerald-400/40 font-bold">
                                    <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-emerald-300 uppercase tracking-wider whitespace-nowrap">Total</td>
                                    {faqirwaliSubTypeFmoMatrix.fmos.map(f => {
                                    const colTotal = faqirwaliSubTypeFmoMatrix.subs.reduce((sum, s) => sum + (faqirwaliSubTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                                    return (
                                      <td key={f} className="px-1 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                                        <span className="font-extrabold text-amber-300">{colTotal}</span>
                                      </td>
                                    )
                                  })}
                                <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                                <span className="font-extrabold text-emerald-300">{faqirwaliPenalties.length}</span>
                                </td>
                              <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-red-400/40">
                                <span className="font-extrabold text-red-300">{faqirwaliSubTypeFmoMatrix.subs.reduce((sum, s) => sum + (faqirwaliSubTypeFmoMatrix.subUnresolved.get(s) || 0), 0)}</span>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
                {/* ✅ FaqirWali section ka close arrow — stats kay end par (HND jaisa) */}
                <div className="flex justify-center -mt-2">
                  <button
                    type="button"
                    onClick={() => setShowFaq(false)}
                    aria-label="Close FaqirWali statistics"
                    className="flex h-9 w-16 items-center justify-center rounded-xl border border-purple-400/30 bg-[#04231c] text-purple-300 hover:bg-purple-500/15 hover:text-white transition"
                  >
                    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 15l-6-6-6 6" />
                    </svg>
                  </button>
                </div>
              </>
            )}
             </>
              )}
            {/* ✅ SINGLE OFFICE DASHBOARD */}
              {allowedOffices.length === 1 && (
                  <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 3v18h18" />
                              <path d="M18.7 8l-5.1 5.2-2.8-2.7L7 14.3" />
                            </svg>
                          </span>
                        <span
                          className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] select-none"
                          onDoubleClick={() => { 
                            if (allowedOffices.includes('hnd')) setHndReportOpen(true)
                            else if (allowedOffices.includes('faqirwali')) setFaqirwaliReportOpen(true)
                          }}
                        >Penalties </span>
                        <span
                          className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] select-none"
                          onDoubleClick={() => { if (allowedOffices.includes('hnd')) setCsReportOpen(true) }}
                        >Statistics</span>
                        </h2>
                        <div className="flex flex-col gap-1.5 sm:gap-2">
                          {[
                            { label: 'Total Penalties', value: loading ? '—' : filteredPenalties.length, border: 'border-amber-400/25', bg: 'bg-amber-500/10', grad: 'bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)]' },
                            { label: 'Resolved', value: resolvedCount, border: 'border-emerald-400/25', bg: 'bg-emerald-500/10', grad: 'bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)]' },
                            { label: 'Un Resolved', value: unresolvedCount, border: 'border-red-400/25', bg: 'bg-red-500/10', grad: 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]' },
                            { label: 'FMO Imposed', value: fmoImposedCount, border: 'border-sky-400/25', bg: 'bg-sky-500/10', grad: 'bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)]' },
                            { label: 'TM Imposed', value: tmImposedCount, border: 'border-purple-400/25', bg: 'bg-purple-500/10', grad: 'bg-[linear-gradient(180deg,#a855f7,#c084fc,#d8b4fe,#c084fc,#a855f7)]' },
                          ].map(row => (
                            <div key={row.label} className={`flex items-center justify-between gap-2 sm:gap-3 rounded-lg sm:rounded-xl border ${row.border} ${row.bg} px-2.5 sm:px-4 py-2 sm:py-3`}>
                              <span className="text-[10px] sm:text-xs md:text-sm font-semibold text-white/70">{row.label}</span>
                              <span className={`text-base sm:text-xl md:text-2xl font-extrabold ${row.grad} bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]`}>{row.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col items-center justify-center gap-2 sm:gap-3 md:gap-4`}>
                        <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3 w-full">
                          <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-300">
                            <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 2 2 7l10 5 10-5-10-5z" />
                              <path d="m2 17 10 5 10-5" />
                              <path d="m2 12 10 5 10-5" />
                            </svg>
                          </span>
                          <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Penalties </span>
                          <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Graphs</span>
                        </h2>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-6 sm:gap-y-6 md:gap-x-8 md:gap-y-8 place-items-center w-full">
                          <RingChart label="Resolved" value={resolvedCount} percent={filteredPenalties.length ? (resolvedCount / filteredPenalties.length) * 100 : 0} color="#34d399" />
                          <RingChart label="Un Resolved" value={unresolvedCount} percent={filteredPenalties.length ? (unresolvedCount / filteredPenalties.length) * 100 : 0} color="#f87171" />
                          <RingChart label="FMO Imposed" value={fmoImposedCount} percent={filteredPenalties.length ? (fmoImposedCount / filteredPenalties.length) * 100 : 0} color="#38bdf8" />
                          <RingChart label="TM Imposed" value={tmImposedCount} percent={filteredPenalties.length ? (tmImposedCount / filteredPenalties.length) * 100 : 0} color="#c084fc" />
                        </div>
                      </div>
                    </div>

                    <div className={`${cardCls} p-3 sm:p-4 md:p-5 lg:p-6 flex flex-col gap-2 sm:gap-3 md:gap-4`}>
                      <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                        <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
                          <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 2 2 7l10 5 10-5-10-5z" />
                            <path d="m2 17 10 5 10-5" />
                            <path d="m2 12 10 5 10-5" />
                          </svg>
                        </span>
                     <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Penalty Types </span>
                     <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Statistics</span>
                   </h2>
                   {subTypeFmoMatrix.subs.length === 0 ? (
                     <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-xs text-white/40">{loading ? 'Loading…' : 'No data available'}</div>
                   ) : (
                     <div className="rounded-xl border border-white/10 overflow-hidden">
                       {/* ✅ Mobile horizontal scroll wrapper */}
                       <div className="overflow-x-auto [-ms-overflow-style:none] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-emerald-500/30 [&::-webkit-scrollbar-thumb]:rounded-full">
                         <table className="min-w-[500px] w-full table-fixed text-[8px] sm:text-[10px] md:text-xs">
                           <thead>
                             <tr className="text-left font-bold tracking-wider text-emerald-200/90 bg-[#0a4038] border-b border-emerald-400/20">
                               <th className="w-[18%] sm:w-[20%] px-1.5 sm:px-2 py-2 sm:py-3 uppercase whitespace-nowrap">Sub Type</th>
                               {subTypeFmoMatrix.fmos.map(f => (
                                 <th key={f} title={titleCase(f)} className="px-1 sm:px-2 py-2 sm:py-3 text-center border-l border-white/10">
                                   <span className="block leading-tight break-words md:[overflow-wrap:normal] text-[6px] lg:text-[7px] xl:text-[8px] 2xl:text-[10px]">{titleCase(f)}</span>
                                 </th>
                               ))}
                               <th className="w-[10%] sm:w-[8%] px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40 uppercase text-emerald-300 whitespace-nowrap">Total</th>
                               <th className="w-[10%] sm:w-[8%] px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-red-400/40 uppercase text-red-300 whitespace-nowrap">Unresolved</th>
                             </tr>
                           </thead>
                           <tbody>
                             {subTypeFmoMatrix.subs.map((s, i) => {
                               const rowTotal = subTypeFmoMatrix.fmos.reduce((sum, f) => sum + (subTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                               return (
                                 <tr key={s} className="border-b border-white/10 last:border-0 hover:bg-white/5 transition">
                                   <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 font-semibold text-white/85 break-words">
                                     <span className="text-white/40 font-bold">{i + 1}.</span> {s}
                                   </td>
                                   {subTypeFmoMatrix.fmos.map(f => {
                                     const c = subTypeFmoMatrix.cells.get(s)?.get(f) || 0
                                     return (
                                       <td key={f} className="px-1 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-white/10">
                                         {c > 0 ? <span className="font-bold text-emerald-300">{c}</span> : <span className="text-white/30 font-bold">-</span>}
                                       </td>
                                     )
                                   })}
                                   <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-emerald-400/40">
                                     <span className="font-extrabold text-amber-300">{rowTotal}</span>
                                   </td>
                                   <td className="px-1.5 sm:px-2 py-1.5 sm:py-2.5 text-center border-l border-red-400/40">
                                     <span className="font-extrabold text-red-300">{subTypeFmoMatrix.subUnresolved.get(s) || 0}</span>
                                   </td>
                                 </tr>
                               )
                             })}
                             <tr className="bg-[#0a4038]/60 border-t-2 border-emerald-400/40 font-bold">
                               <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-emerald-300 uppercase tracking-wider whitespace-nowrap">Total</td>
                               {subTypeFmoMatrix.fmos.map(f => {
                                 const colTotal = subTypeFmoMatrix.subs.reduce((sum, s) => sum + (subTypeFmoMatrix.cells.get(s)?.get(f) || 0), 0)
                                 return (
                                   <td key={f} className="px-1 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                                     <span className="font-extrabold text-amber-300">{colTotal}</span>
                                   </td>
                                 )
                               })}
                               <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-emerald-400/40">
                                 <span className="font-extrabold text-emerald-300">{filteredPenalties.length}</span>
                               </td>
                               <td className="px-1.5 sm:px-2 py-2 sm:py-3 text-center border-l border-red-400/40">
                                 <span className="font-extrabold text-red-300">{subTypeFmoMatrix.subs.reduce((sum, s) => sum + (subTypeFmoMatrix.subUnresolved.get(s) || 0), 0)}</span>
                               </td>
                             </tr>
                           </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
              {/* ✅ Supervisor Statistics — ABI KE LIYE COMMENT-OUT (disable).
                  Zaroorat par sirf `false && ` hata dein, sab wapis active ho jayega. */}
              {false && allowedOffices.length === 2 && supervisorStats.length > 0 && (
              <div className="flex flex-col gap-4">
                <h2 className="text-sm sm:text-base md:text-lg lg:text-xl font-extrabold flex items-center gap-2 sm:gap-3">
                  <span className="flex h-7 w-7 sm:h-8 sm:w-8 md:h-9 md:w-9 items-center justify-center rounded-lg sm:rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
                    <svg className="h-4 w-4 sm:h-5 sm:w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z" />
                      <path d="M12 14a7 7 0 0 0-7 7h14a7 7 0 0 0-7-7z" />
                    </svg>
                  </span>
                  <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Supervisor </span>
                  <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Statistics</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {supervisorStats.map(s => (
                    <div key={`${s.name}-${s.uc_ward}`} className={`${cardCls} p-4 sm:p-5 flex flex-col gap-2.5`}>
                      <div className="min-w-0 text-center">
                        <div className="text-sm sm:text-base font-extrabold text-white truncate" title={s.name}>{s.name}</div>
                        <div className="text-[10px] sm:text-xs font-semibold text-white/50 truncate" title={s.uc_ward}>{s.uc_ward}</div>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        <div className="flex flex-col items-center gap-0.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-1 py-2">
                          <span className="text-[8px] sm:text-[9px] font-bold tracking-wider text-white/60 uppercase">Total</span>
                          <span className="text-base sm:text-lg font-extrabold bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">{s.total}</span>
                        </div>
                        <div className="flex flex-col items-center gap-0.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-1 py-2">
                          <span className="text-[8px] sm:text-[9px] font-bold tracking-wider text-white/60 uppercase">Resolved</span>
                          <span className="text-base sm:text-lg font-extrabold bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">{s.resolved}</span>
                        </div>
                        <div className="flex flex-col items-center gap-0.5 rounded-xl border border-red-400/25 bg-red-500/10 px-1 py-2">
                          <span className="text-[8px] sm:text-[9px] font-bold tracking-wider text-white/60 uppercase">UnResolved</span>
                          <span className="text-base sm:text-lg font-extrabold bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">{s.unresolved}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ===== VIEW: Penalties (table list) ===== */}
        {view === 'list' && (
          <Penalties
            penalties={penalties}
            loading={loading}
            permissions={permissions}
          />
        )}

        {/* ===== VIEW: FMO Statistics ===== */}
        {view === 'fmo' && (
          <FMOStatistics
            penalties={penalties}
            loading={loading}
            permissions={permissions}
          />
        )}
      </main>

      {/* ✅ HND Office Report Popup — sirf HND access walon ke liye, double-click se khulta hai */}
      {hndReportOpen && (
        <>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" onClick={() => setHndReportOpen(false)} />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
            <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-emerald-400/30 bg-[#04231c] shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
              {/* ✅ Popup top bar — title top-LEFT (brackets removed) + buttons right */}
              <div className="flex items-center justify-between gap-3 px-5 pt-4">
                <div className="flex items-baseline gap-2 min-w-0">
                  <div className="text-sm sm:text-base font-extrabold truncate">
                    <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Penalties </span>
                    <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Report</span>
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-bold text-emerald-300 whitespace-nowrap">{hndReportDateLabel}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={copyHndReportAsImage}
                  disabled={copying}
                  className="h-9 px-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 text-emerald-300 text-[10px] sm:text-xs font-bold hover:bg-emerald-500/25 hover:text-white transition flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                  {copying ? 'Copying…' : 'Copy Report'}
                </button>
                <button
                  type="button"
                  onClick={() => setHndReportOpen(false)}
                  aria-label="Close report"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white/70 hover:bg-red-500/15 hover:border-red-400/40 hover:text-red-300 transition"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                </button>
              </div>
              </div>

              <div ref={hndReportRef} className="p-5 flex flex-col gap-2 bg-[#04231c]">
                {/* ✅ Image heading — popup mein hidden, sirf copied image mein dikhegi */}
                <div ref={reportHeadingRef} className="hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
                    <div className="text-sm sm:text-base font-extrabold">
                      <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Penalties </span>
                      <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Report</span>
                    </div>
                    <div className="text-[10px] sm:text-xs font-extrabold text-emerald-300 whitespace-nowrap">{hndReportDateLabel}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-3">
                  <span className="text-xs sm:text-sm font-semibold text-white/70">Total Penalties</span>
                  {hndCellView('total', loading ? '—' : hndPenalties.length, 'text-xl sm:text-2xl font-extrabold bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]')}
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3">
                  <span className="text-xs sm:text-sm font-semibold text-white/70">Resolved</span>
                  {hndCellView('resolved', loading ? '—' : hndResolved, 'text-xl sm:text-2xl font-extrabold bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]')}
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3">
                  <span className="text-xs sm:text-sm font-semibold text-white/70">Un Resolved</span>
                  {hndCellView('unresolved', loading ? '—' : hndUnresolved, 'text-xl sm:text-2xl font-extrabold bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]')}
                </div>
                {/* ✅ First Imposed Time: deadline (ab double-click se editable — temporary, popup band hone par reset) */}
                <div className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${lastImposedOverdue ? 'border-red-400/25 bg-red-500/10' : 'border-sky-400/25 bg-sky-500/10'}`}>
                  <span className="text-xs sm:text-sm font-semibold text-white/70">First Imposed Time</span>
                  {hndCellView(
                    'first_imposed',
                    loading ? '—' : lastImposedInfo
                      ? lastImposedInfo.toLocaleString('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
                      : '—',
                    `text-sm sm:text-lg font-extrabold bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] whitespace-nowrap ${
                      lastImposedOverdue
                        ? 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]'
                        : 'bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)]'
                    }`
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

   {/* ✅ FaqirWali Office Report Popup — sirf FaqirWali access walon ke liye, double-click se khulta hai */}
   {faqirwaliReportOpen && (
     <>
       <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" onClick={() => setFaqirwaliReportOpen(false)} />
       <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
         <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-emerald-400/30 bg-[#04231c] shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
           <div className="flex items-center justify-between gap-3 px-5 pt-4">
             <div className="flex items-baseline gap-2 min-w-0">
               <div className="text-sm sm:text-base font-extrabold truncate">
                 <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Penalties </span>
                 <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Report</span>
               </div>
               <div className="text-[10px] sm:text-[11px] font-bold text-emerald-300 whitespace-nowrap">{hndReportDateLabel}</div>
             </div>
             <div className="flex items-center gap-2 shrink-0">
             <button
               type="button"
               onClick={copyFaqirwaliReportAsImage}
               disabled={faqirwaliCopying}
               className="h-9 px-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 text-emerald-300 text-[10px] sm:text-xs font-bold hover:bg-emerald-500/25 hover:text-white transition flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
             >
               <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
               {faqirwaliCopying ? 'Copying…' : 'Copy Report'}
             </button>
             <button
               type="button"
               onClick={() => setFaqirwaliReportOpen(false)}
               aria-label="Close report"
               className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white/70 hover:bg-red-500/15 hover:border-red-400/40 hover:text-red-300 transition"
             >
               <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
             </button>
           </div>
           </div>
           <div ref={faqirwaliReportRef} className="p-5 flex flex-col gap-2 bg-[#04231c]">
             <div ref={faqirwaliReportHeadingRef} className="hidden">
               <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
                 <div className="text-sm sm:text-base font-extrabold">
                   <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Penalties </span>
                   <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Report</span>
                 </div>
                 <div className="text-[10px] sm:text-xs font-extrabold text-emerald-300 whitespace-nowrap">{hndReportDateLabel}</div>
               </div>
             </div>
             <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-3">
               <span className="text-xs sm:text-sm font-semibold text-white/70">Total Penalties</span>
               {faqirwaliCellView('total', loading ? '—' : faqirwaliPenalties.length, 'text-xl sm:text-2xl font-extrabold bg-[linear-gradient(180deg,#f59e0b,#fbbf24,#fde68a,#fbbf24,#f59e0b)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]')}
             </div>
             <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3">
               <span className="text-xs sm:text-sm font-semibold text-white/70">Resolved</span>
               {faqirwaliCellView('resolved', loading ? '—' : faqirwaliResolved, 'text-xl sm:text-2xl font-extrabold bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]')}
             </div>
             <div className="flex items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3">
               <span className="text-xs sm:text-sm font-semibold text-white/70">Un Resolved</span>
               {faqirwaliCellView('unresolved', loading ? '—' : faqirwaliUnresolved, 'text-xl sm:text-2xl font-extrabold bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]')}
             </div>
             <div className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${lastImposedOverdueFaqirwali ? 'border-red-400/25 bg-red-500/10' : 'border-sky-400/25 bg-sky-500/10'}`}>
               <span className="text-xs sm:text-sm font-semibold text-white/70">First Imposed Time</span>
               {faqirwaliCellView(
                 'first_imposed',
                 loading ? '—' : lastImposedInfoFaqirwali
                   ? lastImposedInfoFaqirwali.toLocaleString('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
                   : '—',
                 `text-sm sm:text-lg font-extrabold bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite] whitespace-nowrap ${
                   lastImposedOverdueFaqirwali
                     ? 'bg-[linear-gradient(180deg,#ef4444,#f87171,#fca5a5,#f87171,#ef4444)]'
                     : 'bg-[linear-gradient(180deg,#0ea5e9,#38bdf8,#7dd3fc,#38bdf8,#0ea5e9)]'
                 }`
               )}
             </div>
           </div>
         </div>
       </div>
     </>
   )}

   {/* ✅ Complains Summary Popup — "Statistics" heading click se khulta hai */}
   {csReportOpen && (
        <>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" onClick={() => setCsReportOpen(false)} />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
            <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-emerald-400/30 bg-[#04231c] shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
              {/* ✅ Top bar: Complains Summary + Date + Copy + Cross */}
              <div className="flex items-center justify-between gap-3 px-5 pt-4">
                <div className="flex items-baseline gap-2 min-w-0">
                  <div className="text-sm sm:text-base font-extrabold truncate">
                    <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Complains </span>
                    <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Summary</span>
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-bold text-emerald-300 whitespace-nowrap">{hndReportDateLabel}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={copyCsReportAsImage}
                    disabled={csCopying}
                    className="h-9 px-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 text-emerald-300 text-[10px] sm:text-xs font-bold hover:bg-emerald-500/25 hover:text-white transition flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  >
                    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                    {csCopying ? 'Copying…' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCsReportOpen(false)}
                    aria-label="Close summary"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white/70 hover:bg-red-500/15 hover:border-red-400/40 hover:text-red-300 transition"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                  </button>
                </div>
              </div>

              {/* ✅ Table area (yahi hissa copy hota hai) */}
              <div ref={csReportRef} className="p-5 bg-[#04231c]">
                {/* ✅ Image heading — popup mein hidden, sirf copied image mein dikhegi */}
                <div ref={csHeadingRef} className="hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2">
                    <div className="text-sm sm:text-base font-extrabold">
                      <span className="bg-[linear-gradient(180deg,#94a3b8,#cbd5e1,#e2e8f0,#cbd5e1,#94a3b8)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Complains </span>
                      <span className="bg-[linear-gradient(180deg,#10b981,#34d399,#6ee7b7,#34d399,#10b981)] bg-[length:100%_200%] bg-clip-text text-transparent animate-[text-run-vertical_2.5s_linear_infinite]">Summary</span>
                    </div>
                    <div className="text-[10px] sm:text-xs font-extrabold text-emerald-300 whitespace-nowrap">{hndReportDateLabel}</div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 overflow-hidden">
                  <table className="w-full table-fixed text-[11px] sm:text-sm">
                    <thead>
                      <tr className="text-left font-bold tracking-wider text-emerald-200/90 bg-[#0a4038] border-b border-emerald-400/20">
                        <th className="w-[40%] px-2.5 sm:px-3 py-2.5 uppercase whitespace-nowrap">Description</th>
                        <th className="px-2 py-2.5 text-center uppercase whitespace-nowrap">Total</th>
                        <th className="px-2 py-2.5 text-center uppercase whitespace-nowrap">Resolved</th>
                        <th className="px-2 py-2.5 text-center uppercase whitespace-nowrap">Pending</th>
                      </tr>
                    </thead>
                    <tbody>
                      {csVisibleRows.map(r => (
                        <tr key={r.key} className="border-b border-white/10 last:border-0 hover:bg-white/5 transition">
                          <td className="px-2.5 sm:px-3 py-2.5">
                            <span className="flex items-center gap-2 sm:gap-2.5 font-semibold text-white/85 min-w-0">
                              <span className={`flex h-6 w-6 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full border ${r.badge}`}>
                                <CsIcon name={r.icon} />
                              </span>
                              {csLabelView(r.key, r.label, 'leading-tight break-words whitespace-normal')}
                              {/* ✅ Chota cross — row skip (temporary), copy image mein hidden */}
                              <button
                                type="button"
                                data-csonly
                                onClick={() => setCsHidden(prev => ({ ...prev, [r.key]: true }))}
                                title="Skip this row (temporary)"
                                className="ml-auto shrink-0 flex h-4 w-4 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/50 hover:bg-red-500/15 hover:border-red-400/40 hover:text-red-300 transition"
                              >
                                <svg className="h-2.5 w-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                              </button>
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-center">{csCellView(`${r.key}_total`, 0, CS_TOTAL_CLS)}</td>
                          <td className="px-2 py-2.5 text-center">{csCellView(`${r.key}_resolved`, 0, CS_RES_CLS)}</td>
                          <td className="px-2 py-2.5 text-center">{csCellView(`${r.key}_pending`, 0, CS_PEND_CLS)}</td>
                        </tr>
                      ))}
                      <tr className="bg-[#0a4038]/60 border-t-2 border-emerald-400/40 font-bold">
                        <td className="px-2.5 sm:px-3 py-3 text-emerald-300 uppercase tracking-wider whitespace-nowrap">
                          <span className="flex items-center gap-2 sm:gap-2.5">
                            <span className="flex h-6 w-6 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-full border border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
                              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 7V4H6l6 8-6 8h12v-3" /></svg>
                            </span>
                            Grand Total
                          </span>
                        </td>
                        <td className="px-2 py-3 text-center"><span className={CS_TOTAL_CLS}>{csGrandTotal.toLocaleString()}</span></td>
                        <td className="px-2 py-3 text-center"><span className={CS_RES_CLS}>{csGrandResolved.toLocaleString()}</span></td>
                        <td className="px-2 py-3 text-center"><span className={CS_PEND_CLS}>{csGrandPending.toLocaleString()}</span></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ✅ Skipped rows — restore chips (copy image mein include NAHI hoti) */}
              {CS_ROWS.some(r => csHidden[r.key]) && (
                <div className="px-5 pb-4 -mt-1 flex flex-wrap gap-1.5">
                  {CS_ROWS.filter(r => csHidden[r.key]).map(r => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setCsHidden(prev => ({ ...prev, [r.key]: false }))}
                      title="Restore this row"
                      className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold text-white/60 hover:bg-emerald-500/15 hover:border-emerald-400/40 hover:text-emerald-300 transition"
                    >
                      <svg className="h-2.5 w-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                      {csEdits[`${r.key}_label`] ?? r.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}