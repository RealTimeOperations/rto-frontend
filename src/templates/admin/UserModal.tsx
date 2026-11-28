import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import type { ModalState } from './types'

type Props = {
  state: ModalState
  lockRole?: 'employee' | 'supervisor'
  onClose: () => void
  onSaved: () => void
}

function isValidEmailFormat(v: string) {
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(v)
}

async function domainHasMx(domain: string): Promise<boolean> {
  try {
    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`)
    if (!res.ok) return true
    const json = await res.json()
    return Array.isArray(json?.Answer) && json.Answer.length > 0
  } catch {
    return true
  }
}

function formatCnic(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 13)
  if (d.length <= 5) return d
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`
}

export default function UserModal({ state, onClose, onSaved, lockRole }: Props) {
  const editing = state.mode === 'edit' ? state.user : null
  const viewing = state.mode === 'view' ? state.user : null
  const [username, setUsername] = useState(editing?.username ?? '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [role, setRole] = useState(lockRole ?? editing?.role ?? 'employee')
  const [status, setStatus] = useState(editing?.status ?? 'active')
  const [cnic, setCnic] = useState(editing?.cnic ?? '')
  const [email, setEmail] = useState('')
  
  const [permAttendance, setPermAttendance] = useState(editing?.can_attendance ?? false)
  const [permVehicles, setPermVehicles] = useState(editing?.can_vehicles ?? false)
  const [permContainers, setPermContainers] = useState(editing?.can_containers ?? false)
  const [permPenalties, setPermPenalties] = useState(editing?.can_penalties ?? false)
  const [permPenaltiesHnd, setPermPenaltiesHnd] = useState(editing?.penalties_hnd_office ?? false)
  const [ucWardOptions, setUcWardOptions] = useState<string[]>([])
  const [supervisorOptions, setSupervisorOptions] = useState<string[]>([])
  const [selectedUcWards, setSelectedUcWards] = useState<string[]>(editing?.allowed_uc_wards ?? [])
  const [selectedSupervisors, setSelectedSupervisors] = useState<string[]>(editing?.allowed_supervisors ?? [])
  const [showUcPanel, setShowUcPanel] = useState(false)
  const [showSupPanel, setShowSupPanel] = useState(false)
  const [permPenaltiesFaqirwali, setPermPenaltiesFaqirwali] = useState(editing?.penalties_faqirwali_office ?? false)
  const [permImposedReport, setPermImposedReport] = useState(editing?.can_imposed_report ?? false)
  
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  
  const typedUsername = useRef(false)
  // ✅ Fetch UC/Wards and Supervisors for multi-select dropdowns
  useEffect(() => {
    async function loadOptions() {
      // 1. UC/Wards (assigned_supervisors ya assigned_employees se)
      const { data: ucRows } = await supabase.from('assigned_supervisors').select('uc_ward')
      if (ucRows) {
        const ucs = [...new Set(ucRows.map((u: any) => u.uc_ward).filter(Boolean))] as string[]
        setUcWardOptions(ucs.sort())
      }
      // 2. Supervisors (contanerlocations table se)
      const { data: contLocs } = await supabase.from('contanerlocations').select('supervisor')
      if (contLocs) {
        const sups = [...new Set(contLocs.map((c: any) => c.supervisor).filter(Boolean))] as string[]
        setSupervisorOptions(sups.sort())
      }
    }
    loadOptions()
  }, [])
  const typedPassword = useRef(false)
  const typedEmail = useRef(false)

  useEffect(() => {
    const target = editing ?? viewing
    if (!target) return
    let alive = true
    ;(async () => {
      const { data } = await supabase
        .from('profiles')
        .select('cnic, email, can_attendance, can_vehicles, can_containers, can_penalties, penalties_hnd_office, penalties_faqirwali_office, can_imposed_report, allowed_uc_wards, allowed_supervisors')        .eq('id', target.id)
        .maybeSingle()
      if (!alive) return
      if (data?.cnic) setCnic(data.cnic)
      if (data?.email) setEmail(data.email)
      if (data) {
        setPermAttendance(Boolean(data.can_attendance))
        setPermVehicles(Boolean(data.can_vehicles))
        setPermContainers(Boolean(data.can_containers))
        setPermPenalties(Boolean(data.can_penalties))
        setPermPenaltiesHnd(Boolean(data.penalties_hnd_office))
        setSelectedUcWards(data.allowed_uc_wards || [])
        setSelectedSupervisors(data.allowed_supervisors || [])
        setPermPenaltiesFaqirwali(Boolean(data.penalties_faqirwali_office))
        setPermImposedReport(Boolean(data.can_imposed_report))
      }
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (state.mode === 'add' && lockRole === 'supervisor') {
      setPermAttendance(false)
      setPermVehicles(false)
      setPermContainers(false)
      setPermPenalties(false)
      setPermPenaltiesHnd(false)
      setPermPenaltiesFaqirwali(false)
      setPermImposedReport(false)
    }
  }, [state.mode, lockRole])

  useEffect(() => {
    if (state.mode !== 'add') return
    const timers = [100, 400, 900].map(ms =>
      setTimeout(() => {
        if (!typedUsername.current) setUsername('')
        if (!typedPassword.current) setPassword('')
        if (!typedEmail.current) setEmail('')
      }, ms)
    )
    return () => timers.forEach(t => clearTimeout(t))
  }, [])

  const roleLabel = lockRole === 'employee' ? 'Employee' : lockRole === 'supervisor' ? 'Supervisor' : 'User'
  const addLabel = lockRole ? `Add ${roleLabel} Login` : 'Add User'
  const title =
    state.mode === 'add'
      ? addLabel
      : state.mode === 'edit'
        ? (lockRole ? `Edit ${roleLabel} Login` : 'Edit User')
        : (lockRole ? `${roleLabel} Details` : 'User Details')

  function friendly(msg: string) {
    if (msg.includes('Username:')) return msg
    if (msg.includes('already taken')) return 'This username is already taken.'
    if (msg.includes('Password must')) return 'Password must be at least 6 characters.'
    return msg
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')

    const roleNow = lockRole ?? role
    const cnicValue = cnic.trim()
    if (roleNow === 'supervisor' && !cnicValue) {
      setError('CNIC is required for Supervisor login.')
      return
    }
    if (cnicValue && !/^\d{5}-\d{7}-\d{1}$/.test(cnicValue)) {
      setError('Please enter a valid CNIC format: 31104-1234567-8')
      return
    }
    
    const emailValue = email.trim().toLowerCase()
    if (roleNow === 'employee') {
      if (!emailValue) {
        setError('Email is required for Employee login.')
        return
      }
      if (!isValidEmailFormat(emailValue)) {
        setError('Enter valid email')
        return
      }
      const domain = emailValue.split('@')[1]
      const mxOk = await domainHasMx(domain)
      if (!mxOk) {
        setError('Enter valid email — this email domain does not exist')
        return
      }
      const { data: available, error: chkErr } = await supabase.rpc('check_email_available', {
        p_email: emailValue,
        p_exclude_id: state.mode === 'edit' && editing ? editing.id : null,
      })
      if (!chkErr && available === false) {
        setError('This email is already registered to another user')
        return
      }
    } else if (emailValue && !isValidEmailFormat(emailValue)) {
      setError('Enter valid email')
      return
    }

    setSaving(true)
    const finalRole = lockRole ?? role

    if (state.mode === 'add') {
      const { data: createdId, error: err } = await supabase.rpc('rto_admin_create_user', {
        p_username: username.trim(),
        p_password: password,
        p_role: finalRole,
      })
      if (err) {
        setError(friendly(err.message))
        setSaving(false)
        return
      }
      if (!createdId) {
        setError('Account creation could not be confirmed. Refresh the user list.')
        setSaving(false)
        return
      }
      if (createdId) {
        const upd: Record<string, any> = {}
        if (finalRole === 'supervisor') upd.cnic = cnicValue || null
        if (finalRole === 'employee') upd.email = emailValue || null
        if (finalRole === 'employee' || finalRole === 'supervisor') {
          upd.can_attendance = permAttendance
          upd.can_vehicles = permVehicles
          upd.can_containers = permContainers
          upd.can_penalties = permPenalties
          upd.penalties_hnd_office = permPenaltiesHnd
          upd.allowed_uc_wards = selectedUcWards
          upd.allowed_supervisors = selectedSupervisors
          upd.penalties_faqirwali_office = permPenaltiesFaqirwali
          upd.can_imposed_report = permImposedReport
        }
        const { error: profileError } = await supabase.from('profiles').update(upd).eq('id', createdId)
        if (profileError) {
          setError('Account created, but profile settings could not be saved: ' + profileError.message)
          setSaving(false)
          return
        }
      }
      setPassword('')
      onSaved()
    } else if (state.mode === 'edit' && editing) {
      const passwordChanged = typedPassword.current && password !== ''
      const { error: err } = await supabase.rpc('rto_admin_update_user', {
        p_id: editing.id,
        p_username: username.trim(),
        p_password: passwordChanged ? password : null,
        p_role: finalRole,
        p_status: status,
      })
      if (err) {
        setError(friendly(err.message))
        setSaving(false)
        return
      }
      const upd: Record<string, any> = {}
      if (finalRole === 'supervisor') upd.cnic = cnicValue || null
      if (finalRole === 'employee') upd.email = emailValue || null
      if (finalRole === 'employee' || finalRole === 'supervisor') {
        upd.can_attendance = permAttendance
        upd.can_vehicles = permVehicles
        upd.can_containers = permContainers
        upd.can_penalties = permPenalties
        upd.penalties_hnd_office = permPenaltiesHnd
        upd.allowed_uc_wards = selectedUcWards
        upd.allowed_supervisors = selectedSupervisors
        upd.penalties_faqirwali_office = permPenaltiesFaqirwali
        upd.can_imposed_report = permImposedReport
      }
      const { error: profileError } = await supabase.from('profiles').update(upd).eq('id', editing.id)
      if (profileError) {
        setError('Account updated, but profile settings could not be saved: ' + profileError.message)
        setSaving(false)
        return
      }
      setPassword('')
      onSaved()
    }
    setSaving(false)
  }

  const inputClass = 'w-full h-9 sm:h-11 px-3 sm:px-4 bg-white/5 border border-white/15 rounded-xl text-white text-sm outline-none focus:border-emerald-500 transition'
  const finalRole = lockRole ?? role

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-5 pt-8 sm:pt-5 bg-black/60 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-md bg-linear-to-br from-[#0d372c] to-[#08261f] border border-emerald-400/20 rounded-2xl p-5 sm:p-7 shadow-[0_25px_60px_rgba(0,0,0,0.6)] my-auto">
        <h3 className="running-text text-base sm:text-lg font-bold mb-4 sm:mb-5">{title}</h3>
        {viewing ? (
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4"><span className="text-white/50">Username</span><span className="text-white font-mono">{viewing.username}</span></div>
            {viewing.role === 'supervisor' ? (
              <div className="flex justify-between gap-4"><span className="text-white/50">CNIC</span><span className="text-white font-mono">{cnic || '—'}</span></div>
            ) : (
              <div className="flex justify-between gap-4"><span className="text-white/50">Email</span><span className="text-white font-mono">{email || '—'}</span></div>
            )}
            <div className="flex justify-between gap-4"><span className="text-white/50">Role</span><span className="text-white capitalize">{viewing.role}</span></div>
            <div className="flex justify-between gap-4"><span className="text-white/50">Status</span><span className="text-white capitalize">{viewing.status}</span></div>
            <div className="flex justify-between gap-4"><span className="text-white/50">Created</span><span className="text-white">{new Date(viewing.created_at).toLocaleString()}</span></div>
            <button onClick={onClose} className="running-button w-full py-2 sm:py-2.5 rounded-full text-white text-sm font-bold mt-2 hover:opacity-90 transition">Close</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck="false" className="space-y-3 sm:space-y-4">
            <input type="text" name="hf_username" autoComplete="username" tabIndex={-1} aria-hidden="true" className="absolute -left-248 h-0 w-0 opacity-0" />
            <input type="password" name="hf_password" autoComplete="current-password" tabIndex={-1} aria-hidden="true" className="absolute -left-248 h-0 w-0 opacity-0" />
            {/* ✅ Dummy email field to catch browser autofill */}
            <input type="email" name="hf_email" autoComplete="email" tabIndex={-1} aria-hidden="true" className="absolute -left-248 h-0 w-0 opacity-0" />
            {error && (
              <div className="bg-red-500/10 border border-red-500/40 text-red-300 text-sm p-3 rounded-xl text-center">{error}</div>
            )}
            <div>
              <label className="block text-xs font-semibold text-white/70 mb-1.5">Username</label>
              <input required value={username} onChange={e => { typedUsername.current = true; setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '')) }} placeholder="e.g. ali_123" maxLength={30} autoComplete="off" className={inputClass} />
              <p className="text-white/40 text-xs mt-1">3-30 characters, letters, numbers, underscore only</p>
            </div>
            {finalRole === 'employee' && (
              <div>
                <label className="block text-xs font-semibold text-white/70 mb-1.5">Email <span className="text-red-300">*</span> <span className="text-white/40">(used for login)</span></label>
                <input 
                  type="email" 
                  required 
                  value={email} 
                  onChange={e => { typedEmail.current = true; setEmail(e.target.value) }} 
                  placeholder="e.g. ali@gmail.com" 
                  autoComplete="new-email" 
                  readOnly
                  onFocus={e => e.target.removeAttribute('readOnly')}
                  className={inputClass} 
                />
              </div>
            )}
            {finalRole === 'supervisor' && (
              <div>
                <label className="block text-xs font-semibold text-white/70 mb-1.5">CNIC <span className="text-red-300">*</span> <span className="text-white/40">(used for login)</span></label>
                <input required value={cnic} onChange={e => setCnic(formatCnic(e.target.value))} placeholder="31104-1234567-8" inputMode="numeric" className={inputClass} />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-white/70 mb-1.5">Password {state.mode === 'edit' && <span className="text-white/40">(leave blank to keep current)</span>}</label>
              <div className="relative">
                <input type={showPassword ? 'text' : 'password'} required={state.mode === 'add'} autoComplete="new-password" value={password} onChange={e => { typedPassword.current = true; setPassword(e.target.value) }} placeholder="••••••••" className={`${inputClass} pr-12`} />
                <button type="button" onClick={async () => {
  if (showPassword) {
    setShowPassword(false)
    if (!typedPassword.current) setPassword('')
    return
  }

  if (editing?.role === 'employee' && !typedPassword.current) {
    const { data, error: revealError } = await supabase.rpc(
      'rto_admin_reveal_password',
      { p_id: editing.id }
    )

    if (revealError) {
      setError(revealError.message)
      return
    }

    if (data === null || data === '') {
      setError('Current password is unavailable. Set the password once to enable future viewing.')
      return
    }

    setPassword(String(data))
  }

  setError('')
  setShowPassword(true)
}} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 transition">
                  {showPassword ? (
                    <svg className="h-5 w-5 animate-[eye-stroke-cycle_6s_ease-in-out_infinite]" viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" /><path d="M9.9 4.24A9.12 4.24 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" /><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>
                  ) : (
                    <svg className="h-5 w-5 animate-[eye-stroke-cycle_6s_ease-in-out_infinite]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                  )}
                </button>
              </div>
            </div>
            <div className={lockRole ? '' : 'grid grid-cols-2 gap-3'}>
              {!lockRole && (
                <div>
                  <label className="block text-xs font-semibold text-white/70 mb-1.5">User Type</label>
                  <select value={role} onChange={e => setRole(e.target.value)} className={inputClass}>
                    <option value="employee">Employee</option>
                    <option value="supervisor">Supervisor</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-white/70 mb-1.5">Status</label>
                <select value={status} onChange={e => setStatus(e.target.value)} className={inputClass}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            {/* ✅ Data Access Assignment — sirf edit mode, Status ke baad.
                 Default: sirf chips (info). Dropdown sirf jab + Assign / Edit dabayein. OK se band. */}
            {state.mode === 'edit' && (permAttendance || permContainers) && (
              <div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3">
                <div className="text-xs font-bold tracking-widest text-white/60 uppercase">Data Access Assignment</div>

                {permAttendance && (
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-white/70 font-semibold">Attendance — UC/Wards</span>
                      <button
                        type="button"
                        onClick={() => setShowUcPanel(v => !v)}
                        className="px-2.5 py-1 rounded-lg text-[10px] font-bold border border-sky-400/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/25 transition"
                      >
                        {showUcPanel ? 'Close' : selectedUcWards.length ? 'Edit' : '+ Assign'}
                      </button>
                    </div>
                    {!showUcPanel && selectedUcWards.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {selectedUcWards.map(uc => (
                          <span key={uc} className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/40 text-[10px] font-bold">{uc}</span>
                        ))}
                      </div>
                    )}
                    {showUcPanel && (
                      <div className="mt-2 rounded-lg border border-white/10 bg-black/20 p-2">
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {ucWardOptions.length === 0 ? (
                            <div className="text-[10px] text-white/40">No UC/Wards found in DB</div>
                          ) : (
                            ucWardOptions.map(uc => (
                              <label key={uc} className="flex items-center gap-2 text-[11px] text-white/80 cursor-pointer hover:bg-white/5 px-2 py-1 rounded">
                                <input
                                  type="checkbox"
                                  checked={selectedUcWards.includes(uc)}
                                  onChange={e => {
                                    if (e.target.checked) setSelectedUcWards(prev => [...prev, uc])
                                    else setSelectedUcWards(prev => prev.filter(u => u !== uc))
                                  }}
                                  className="accent-sky-500 h-3.5 w-3.5"
                                />
                                <span className="truncate">{uc}</span>
                              </label>
                            ))
                          )}
                        </div>
                        <div className="flex gap-2 mt-2 pt-2 border-t border-white/10">
                          <button type="button" onClick={() => setShowUcPanel(false)} className="flex-1 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/30 transition">OK</button>
                          <button type="button" onClick={() => setSelectedUcWards([])} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white/5 border border-white/15 text-white/60 hover:bg-white/10 transition">Clear (All Access)</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {permContainers && (
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-white/70 font-semibold">Containers — Supervisors</span>
                      <button
                        type="button"
                        onClick={() => setShowSupPanel(v => !v)}
                        className="px-2.5 py-1 rounded-lg text-[10px] font-bold border border-lime-400/40 bg-lime-500/10 text-lime-300 hover:bg-lime-500/25 transition"
                      >
                        {showSupPanel ? 'Close' : selectedSupervisors.length ? 'Edit' : '+ Assign'}
                      </button>
                    </div>
                    {!showSupPanel && selectedSupervisors.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {selectedSupervisors.map(sup => (
                          <span key={sup} className="px-2 py-0.5 rounded-full bg-lime-500/15 text-lime-300 border border-lime-500/40 text-[10px] font-bold">{sup}</span>
                        ))}
                      </div>
                    )}
                    {showSupPanel && (
                      <div className="mt-2 rounded-lg border border-white/10 bg-black/20 p-2">
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {supervisorOptions.length === 0 ? (
                            <div className="text-[10px] text-white/40">No Supervisors found in DB</div>
                          ) : (
                            supervisorOptions.map(sup => (
                              <label key={sup} className="flex items-center gap-2 text-[11px] text-white/80 cursor-pointer hover:bg-white/5 px-2 py-1 rounded">
                                <input
                                  type="checkbox"
                                  checked={selectedSupervisors.includes(sup)}
                                  onChange={e => {
                                    if (e.target.checked) setSelectedSupervisors(prev => [...prev, sup])
                                    else setSelectedSupervisors(prev => prev.filter(s => s !== sup))
                                  }}
                                  className="accent-lime-500 h-3.5 w-3.5"
                                />
                                <span className="truncate">{sup}</span>
                              </label>
                            ))
                          )}
                        </div>
                        <div className="flex gap-2 mt-2 pt-2 border-t border-white/10">
                          <button type="button" onClick={() => setShowSupPanel(false)} className="flex-1 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/30 transition">OK</button>
                          <button type="button" onClick={() => setSelectedSupervisors([])} className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white/5 border border-white/15 text-white/60 hover:bg-white/10 transition">Clear (All Access)</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            
            {((finalRole === 'employee' || finalRole === 'supervisor') && state.mode === 'edit') && (
              <div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3">
                <div className="text-xs font-bold tracking-widest text-white/60 uppercase">Dashboard Access</div>
                {[
                  { key: 'attendance', label: 'Attendance', value: permAttendance, set: setPermAttendance, onTrack: 'bg-emerald-500/30 border-emerald-400/60', onKnob: 'translate-x-5 bg-emerald-300' },
                  { key: 'vehicles', label: 'Vehicles', value: permVehicles, set: setPermVehicles, onTrack: 'bg-sky-500/30 border-sky-400/60', onKnob: 'translate-x-5 bg-sky-300' },
                  { key: 'containers', label: 'Containers', value: permContainers, set: setPermContainers, onTrack: 'bg-lime-500/30 border-lime-400/60', onKnob: 'translate-x-5 bg-lime-300' },
                  { key: 'penalties', label: 'Penalties', value: permPenalties, set: setPermPenalties, onTrack: 'bg-amber-500/30 border-amber-400/60', onKnob: 'translate-x-5 bg-amber-300' },
                ].map(t => (
                  <label key={t.key} className="flex items-center justify-between cursor-pointer group">
                    <span className="text-sm text-white/80 font-medium">{t.label}</span>
                    <button type="button" onClick={() => t.set(!t.value)} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 ${t.value ? t.onTrack : 'bg-white/10 border-white/20'}`}>
                      <span className={`inline-block h-5 w-5 rounded-full shadow transition-transform duration-200 ${t.value ? t.onKnob : 'translate-x-0.5 bg-white/70'}`} />
                    </button>
                  </label>
                ))}
                {permPenalties && (
                  <div className="ml-4 mt-2 space-y-2 border-l-2 border-amber-400/30 pl-3">
                    <label className="flex items-center justify-between cursor-pointer group">
                      <span className="text-xs text-white/60 font-medium">HND Office Access</span>
                      <button type="button" onClick={() => setPermPenaltiesHnd(!permPenaltiesHnd)} className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 ${permPenaltiesHnd ? 'bg-amber-500/30 border-amber-400/60' : 'bg-white/10 border-white/20'}`}>
                        <span className={`inline-block h-4 w-4 rounded-full shadow transition-transform duration-200 ${permPenaltiesHnd ? 'translate-x-4 bg-amber-300' : 'translate-x-0.5 bg-white/70'}`} />
                      </button>
                    </label>
                <label className="flex items-center justify-between cursor-pointer group">
                  <span className="text-xs text-white/60 font-medium">FaqirWali Office Access</span>
                  <button type="button" onClick={() => setPermPenaltiesFaqirwali(!permPenaltiesFaqirwali)} className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 ${permPenaltiesFaqirwali ? 'bg-amber-500/30 border-amber-400/60' : 'bg-white/10 border-white/20'}`}>
                    <span className={`inline-block h-4 w-4 rounded-full shadow transition-transform duration-200 ${permPenaltiesFaqirwali ? 'translate-x-4 bg-amber-300' : 'translate-x-0.5 bg-white/70'}`} />
                  </button>
                </label>
                  {/* ✅ Imposed Report Access toggle */}
                  <label className="flex items-center justify-between cursor-pointer group">
                    <span className="text-xs text-white/60 font-medium">Imposed Report Access</span>
                    <button type="button" onClick={() => setPermImposedReport(!permImposedReport)} className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 ${permImposedReport ? 'bg-amber-500/30 border-amber-400/60' : 'bg-white/10 border-white/20'}`}>
                      <span className={`inline-block h-4 w-4 rounded-full shadow transition-transform duration-200 ${permImposedReport ? 'translate-x-4 bg-amber-300' : 'translate-x-0.5 bg-white/70'}`} />
                    </button>
                  </label>
                </div>
              )}
                <p className="text-[11px] text-white/40">Selected dashboards will be visible to this employee after login.</p>
              </div>
            )}
            
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => { setPassword(''); onClose() }} className="flex-1 py-2 sm:py-2.5 bg-white/5 border border-white/15 rounded-full text-white/70 text-sm font-semibold hover:bg-white/10 transition">Cancel</button>
              <button type="submit" disabled={saving} className="running-button flex-1 py-2 sm:py-2.5 rounded-full text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50">
                {saving ? 'Saving…' : state.mode === 'add' ? addLabel : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}