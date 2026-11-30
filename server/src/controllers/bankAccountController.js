import { BankAccount } from '../models/BankAccount.js'
import { getPool } from '../config/db.js'
import {
  calculateLiveCashSummary,
  updateCashAccount,
  deleteCashAccount,
  getCashAccountConfig,
} from './cashController.js'

export const getBankAccounts = async (_req, res, next) => {
  try {
    const pool = getPool()
    let accounts = await BankAccount.findActive()

    const hasCash = accounts.some((a) => a.isCash)
    if (!hasCash) {
      const cashConfig = await getCashAccountConfig(pool)
      if (cashConfig.is_active !== false) {
        const cashSummary = await calculateLiveCashSummary(pool)
        const initBalance = cashConfig.balance !== null ? cashConfig.balance : cashSummary.balance
        await pool.query(
          `INSERT INTO bank_accounts
            (account_number, account_number_tag, bank_name, account_holder_name, ifsc_code, account_code, balance, credit, accent_color, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          ['CASH', 'CASH ACCOUNT', 'Cash in Hand', 'Cash Account', '', 'CASH', initBalance, 0, '#10B981']
        )
        accounts = await BankAccount.findActive()
      }
    }

    res.json(accounts)
  } catch (error) {
    next(error)
  }
}

export const getBankAccountById = async (req, res, next) => {
  try {
    const account = await BankAccount.findById(req.params.id)
    if (!account) {
      return res.status(404).json({ error: 'Bank account not found' })
    }
    res.json(account)
  } catch (error) {
    next(error)
  }
}

export const createBankAccount = async (req, res, next) => {
  try {
    const {
      bankName,
      ifscCode,
      accountHolderName,
      accountNumber,
      balance,
      credit,
      accountCode,
      accountNumberTag,
      accentColor,
    } = req.body

    // 1. Bank Name validation
    if (!bankName || !bankName.trim()) {
      return res.status(400).json({ error: 'Bank name is required' })
    }

    // 2. IFSC Code validation (Standard Indian IFSC: 4 alphabetic, 0, 6 alphanumeric) - Optional
    const trimmedIfsc = (ifscCode || '').trim().toUpperCase()
    if (trimmedIfsc) {
      const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/
      if (!ifscRegex.test(trimmedIfsc)) {
        return res.status(400).json({ error: 'Invalid IFSC code format (must be 11 characters e.g. HDFC0001234)' })
      }
    }

    // 3. Account Holder Name validation (Optional)
    const trimmedHolder = (accountHolderName || '').trim()

    // 4. Account Number validation (Optional: standard format 9 to 18 digits)
    const trimmedAccNum = String(accountNumber !== undefined && accountNumber !== null ? accountNumber : '').trim()
    if (trimmedAccNum) {
      const accNumRegex = /^\d{9,18}$/
      if (!accNumRegex.test(trimmedAccNum)) {
        return res.status(400).json({ error: 'Account number must be between 9 and 18 digits' })
      }

      // Prevent duplicate account creation
      const existing = await BankAccount.findByAccountNumber(trimmedAccNum)
      if (existing) {
        return res.status(400).json({ error: 'A bank account with this account number already exists' })
      }
    }

    // 5. Initial Deposit / Opening Balance validation (Optional: defaults to 0, reject negative/invalid if provided)
    let numBalance = 0
    if (balance !== undefined && balance !== null && balance !== '') {
      numBalance = Number(balance)
      if (isNaN(numBalance) || numBalance < 0) {
        return res.status(400).json({ error: 'Opening balance must be 0 or a positive number' })
      }
    }

    const account = await BankAccount.create({
      accountNumber: trimmedAccNum,
      accountNumberTag,
      bankName: bankName.trim(),
      accountHolderName: trimmedHolder,
      ifscCode: trimmedIfsc,
      accountCode,
      balance: numBalance,
      credit: credit !== undefined ? Number(credit) : 0,
      accentColor,
    })
    res.status(201).json(account)
  } catch (error) {
    next(error)
  }
}

export const updateBankAccount = async (req, res, next) => {
  try {
    if (req.params.id === 'cash') {
      return updateCashAccount(req, res, next)
    }
    const account = await BankAccount.update(req.params.id, req.body)
    if (!account) {
      return res.status(404).json({ error: 'Bank account not found' })
    }
    res.json(account)
  } catch (error) {
    next(error)
  }
}

export const deleteBankAccount = async (req, res, next) => {
  try {
    if (req.params.id === 'cash') {
      return deleteCashAccount(req, res, next)
    }
    const account = await BankAccount.delete(req.params.id)
    if (!account) {
      return res.status(404).json({ error: 'Bank account not found' })
    }
    res.json({ message: 'Bank account deleted successfully' })
  } catch (error) {
    next(error)
  }
}

// All created_at columns are DATETIME type in MySQL.
// DATETIME stores the literal value of CURRENT_TIMESTAMP from the MySQL server.
// On production (Hostinger, UTC MySQL): stores UTC time.
// On local (XAMPP, IST): stores IST time.
// Fix: use CONVERT_TZ in SQL to convert from MySQL server's global timezone to IST (+05:30).
// This function receives an IST string and formats it for display.
function formatActualDateTime(rawDbStr, fallbackDate) {
  const str = String(rawDbStr || fallbackDate || '').trim()
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/)
  if (match) {
    const [_, y, m, d, hh, mm] = match
    const year = Number(y)
    const month = Number(m) - 1
    const day = Number(d)
    const hour24 = hh !== undefined ? Number(hh) : 12
    const minute = mm !== undefined ? Number(mm) : 0
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const monthName = months[month] || ''
    const period = hour24 >= 12 ? 'pm' : 'am'
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
    const minutePad = String(minute).padStart(2, '0')
    // rawTimestamp: treat as IST, convert to UTC ms for consistent cross-env sorting
    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
    const rawTimestamp = Date.UTC(year, month, day, hour24, minute) - IST_OFFSET_MS
    return {
      date: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      dateTime: `${day} ${monthName} ${year}, ${hour12}:${minutePad} ${period}`,
      rawTimestamp,
    }
  }
  const d = new Date(str)
  return {
    date: isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10),
    dateTime: isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN'),
    rawTimestamp: isNaN(d.getTime()) ? 0 : d.getTime(),
  }
}

export const getBankTransactions = async (req, res, next) => {
  try {
    const { bankAccountId, type, search, startDate, endDate, limit } = req.query
    const pool = getPool()

    // 1. Fetch active bank accounts to map balances and details
    const [bankRows] = await pool.query(
      'SELECT id, bank_name, account_number, balance FROM bank_accounts WHERE is_active = 1'
    )
    const bankMap = new Map()
    for (const b of bankRows) {
      bankMap.set(String(b.id), b)
    }

    // 2. Fetch incoming / credit transactions (client_payments)
    const [clientPayments] = await pool.query(`
      SELECT 
        cp.id,
        COALESCE(cp.type, 'credit') AS txn_type,
        cp.type,
        cp.amount,
        DATE_FORMAT(CONVERT_TZ(cp.created_at, @@global.time_zone, '+05:30'), '%Y-%m-%d %H:%i:%s') AS created_at_str,
        CAST(cp.payment_date AS CHAR) AS payment_date_str,
        cp.payment_date,
        cp.created_at,
        cp.title,
        cp.payment_method,
        cp.reference,
        cp.status,
        cp.bank_account_id,
        ba.bank_name,
        ba.account_number,
        ba.balance AS bank_current_balance,
        cp.site_id,
        s.name AS site_name,
        s.location AS site_location,
        cp.client_id,
        COALESCE(c.owner_name, so.name, s.site_owner) AS client_name,
        COALESCE(c.mobile_number, so.phone) AS client_phone,
        cp.consulting_id,
        c.owner_name AS consulting_owner_name,
        c.mobile_number AS consulting_mobile_number,
        c.remark AS consulting_remark
      FROM client_payments cp
      LEFT JOIN bank_accounts ba ON ba.id = cp.bank_account_id AND ba.is_active = 1
      LEFT JOIN sites s ON s.id = cp.site_id
      LEFT JOIN site_owners so ON so.id = cp.client_id
      LEFT JOIN consultings c ON c.id = cp.consulting_id
      WHERE cp.amount > 0 AND (ba.id IS NOT NULL OR LOWER(cp.payment_method) LIKE '%cash%' OR cp.bank_account_id IS NULL)
    `)

    // 3. Fetch outgoing / debit transactions (expense payments)
    const [expenses] = await pool.query(`
      SELECT 
        ep.id,
        'debit' AS txn_type,
        ep.amount,
        e.amount AS total_bill_amount,
        e.id AS expense_id,
        DATE_FORMAT(CONVERT_TZ(ep.created_at, @@global.time_zone, '+05:30'), '%Y-%m-%d %H:%i:%s') AS created_at_str,
        CAST(ep.payment_date AS CHAR) AS payment_date_str,
        ep.payment_date,
        ep.created_at,
        e.category,
        ep.payment_method,
        ep.reference AS remark,
        ep.notes,
        e.status,
        e.applied_to_material,
        ep.bank_account_id,
        ba.bank_name,
        ba.account_number,
        ba.balance AS bank_current_balance,
        ep.site_id,
        s.name AS site_name,
        s.location AS site_location,
        ep.supplier_id,
        sup.name AS supplier_name,
        sup.company_name AS supplier_company
      FROM expense_payments ep
      INNER JOIN expenses e ON e.id = ep.expense_id
      LEFT JOIN bank_accounts ba ON ba.id = ep.bank_account_id AND ba.is_active = 1
      INNER JOIN sites s ON s.id = ep.site_id
      LEFT JOIN suppliers sup ON sup.id = ep.supplier_id
      WHERE ep.amount > 0 AND (ba.id IS NOT NULL OR LOWER(ep.payment_method) LIKE '%cash%' OR ep.bank_account_id IS NULL)
    `)

    // 3b. Fetch worker initial advance payments paid from bank accounts on joining
    const [workerInitialAdvances] = await pool.query(`
      SELECT 
        l.id,
        'debit' AS txn_type,
        l.advance_amount AS amount,
        DATE_FORMAT(CONVERT_TZ(l.created_at, @@global.time_zone, '+05:30'), '%Y-%m-%d %H:%i:%s') AS created_at_str,
        CAST(l.joining_date AS CHAR) AS payment_date_str,
        l.joining_date AS payment_date,
        l.created_at,
        l.name AS worker_name,
        l.phone AS worker_phone,
        l.trade,
        l.remarks,
        l.status,
        l.advance_amount,
        l.bank_account_id,
        ba.bank_name,
        ba.account_number,
        ba.balance AS bank_current_balance,
        l.site_id,
        s.name AS site_name,
        s.location AS site_location
      FROM labours l
      LEFT JOIN bank_accounts ba ON ba.id = l.bank_account_id AND ba.is_active = 1
      LEFT JOIN sites s ON s.id = l.site_id
      WHERE l.advance_amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM worker_payments wp 
          WHERE wp.worker_id = l.id 
            AND wp.payment_type = 'Advance Payment'
        )
        AND (ba.id IS NOT NULL OR LOWER(l.remarks) LIKE '%cash%' OR l.bank_account_id IS NULL)
    `)

    // 3c. Fetch recorded worker payments (wage payments, additional advances, settlements)
    const [workerRecordedPayments] = await pool.query(`
      SELECT 
        wp.id,
        wp.worker_id,
        wp.site_id,
        wp.bank_account_id,
        wp.payment_date,
        wp.amount,
        wp.payment_type,
        wp.payment_method,
        wp.reference_id,
        wp.remarks,
        wp.created_by,
        wp.created_at,
        DATE_FORMAT(CONVERT_TZ(wp.created_at, @@global.time_zone, '+05:30'), '%Y-%m-%d %H:%i:%s') AS created_at_str,
        CAST(wp.payment_date AS CHAR) AS payment_date_str,
        l.name AS worker_name,
        l.phone AS worker_phone,
        l.trade,
        s.name AS site_name,
        s.location AS site_location,
        ba.bank_name,
        ba.account_number,
        ba.balance AS bank_current_balance
      FROM worker_payments wp
      INNER JOIN labours l ON l.id = wp.worker_id
      LEFT JOIN bank_accounts ba ON ba.id = wp.bank_account_id AND ba.is_active = 1
      LEFT JOIN sites s ON s.id = wp.site_id
      WHERE wp.amount > 0 AND (ba.id IS NOT NULL OR LOWER(wp.payment_method) LIKE '%cash%' OR wp.bank_account_id IS NULL)
    `)

    // 3d. Fetch direct cash entries from cash table
    const [cashRows] = await pool.query(`
      SELECT 
        id,
        amount,
        DATE_FORMAT(CONVERT_TZ(created_at, @@global.time_zone, '+05:30'), '%Y-%m-%d %H:%i:%s') AS created_at_str,
        CAST(date AS CHAR) AS payment_date_str,
        date AS payment_date,
        created_at,
        description
      FROM cash
      WHERE amount > 0
    `)

    // 4. Map client payments into standardized transaction objects
    const creditTxns = clientPayments.map((cp) => {
      const isAdvance = cp.title && (cp.title.toLowerCase().includes('initial') || cp.title.toLowerCase().includes('advance'))
      const isRefund = cp.title && (cp.title.toLowerCase().includes('refund') || cp.title.toLowerCase().includes('credit'))
      const isDebit = cp.txn_type === 'debit' || cp.type === 'debit'
      const isConsulting = Boolean(cp.consulting_id) || (cp.title && cp.title.toLowerCase().includes('consulting'))
      const isOther = cp.title && cp.title.toLowerCase().includes('other') && !cp.title.toLowerCase().includes('bank transfer')
      const isTransfer = cp.title && cp.title.toLowerCase().includes('bank transfer')
      const isInternalTransfer = isTransfer && Boolean(cp.reference && cp.reference.includes('[TRANSFER-INTERNAL]'))
      const isOtherTransfer = isTransfer && Boolean(cp.reference && (cp.reference.includes('[TRANSFER-OTHER]') || cp.title.includes('Other Account')))

      let title = isAdvance ? 'Site Advance Received' : (cp.title || 'Client Payment Received')
      let category = isRefund ? 'Credit / Refund' : (isAdvance ? 'Site Advance' : (isDebit ? 'Debit / Expense' : 'Credit / Incoming'))
      if (isRefund) {
        title = cp.title || 'Material Purchase Refund'
      } else if (isDebit) {
        title = cp.title || 'Site Owner Payment'
      }

      if (isConsulting) {
        title = 'Consulting Payment Received'
        category = 'Consulting'
      } else if (isOther) {
        title = cp.title || (isDebit ? 'Other - Send' : 'Other - Receive')
        category = 'Other'
      } else if (isTransfer) {
        category = 'Bank Transfer'
        if (isInternalTransfer) {
          title = isDebit ? 'Bank Transfer (Sent)' : 'Bank Transfer (Received)'
        } else if (isOtherTransfer) {
          title = 'Bank Transfer (Other Account)'
        } else {
          title = cp.title || 'Bank Transfer'
        }
      }

      const hasRealAccount = cp.bank_account_id && bankMap.has(String(cp.bank_account_id))
      const isCash = !hasRealAccount && (!cp.bank_account_id || String(cp.bank_account_id) === 'cash' || String(cp.payment_method || '').toLowerCase() === 'cash')
      const bankAccountId = isCash ? 'cash' : (cp.bank_account_id || null)
      const bankName = isCash ? 'Cash' : (cp.bank_name || (cp.bank_account_id ? bankMap.get(String(cp.bank_account_id))?.bank_name : null) || 'Bank Account')
      const siteText = cp.site_name || 'Construction Site'
      let subtitle = isCash
        ? `${siteText} · Cash`
        : (isRefund ? `${siteText} · Refund to ${bankName}` : `${siteText} · ${bankName}`)
      if (isOther) {
        subtitle = `${bankName} · Other Transaction`
      } else if (isConsulting) {
        const owner = cp.consulting_owner_name || cp.client_name || (cp.title ? cp.title.replace(/^Consulting\s*-\s*/i, '').trim() : '') || 'Consulting'
        subtitle = `${owner} · ${bankName}`
      }

      const numAmount = Number(cp.amount || 0)
      const parsedTime = formatActualDateTime(cp.created_at_str, cp.payment_date_str)

      let partyName = isRefund ? 'Material Purchase Refund' : (cp.client_name || 'Site Owner')
      let partyType = isRefund ? 'Supplier' : (isDebit ? 'Site Owner' : 'Client')
      let displayRemark = cp.reference || cp.title || ''

      if (isConsulting) {
        const owner = cp.consulting_owner_name || cp.client_name || (cp.title ? cp.title.replace(/^Consulting\s*-\s*/i, '').trim() : '') || 'Consulting Client'
        partyName = owner
        partyType = 'Consulting'
        displayRemark = cp.reference || cp.consulting_remark || cp.title || 'Consulting Payment'
      } else if (isOther) {
        partyName = cp.reference || (isDebit ? 'Other Payment' : 'Other Receipt')
        partyType = 'Other'
      } else if (isTransfer) {
        if (isInternalTransfer) {
          const cleanRef = (cp.reference || '').replace('[TRANSFER-INTERNAL]', '').trim()
          if (cleanRef.includes(' · ')) {
            const parts = cleanRef.split(' · ')
            subtitle = `${bankName} · ${parts[0]}`
            partyName = parts[0]
            displayRemark = parts.slice(1).join(' · ')
          } else {
            subtitle = `${bankName} · ${cleanRef}`
            partyName = cleanRef
            displayRemark = cleanRef
          }
          partyType = 'Bank Transfer'
        } else if (isOtherTransfer) {
          const cleanRef = (cp.reference || '').replace('[TRANSFER-OTHER]', '').trim()
          if (cleanRef.includes(' · ')) {
            const parts = cleanRef.split(' · ')
            subtitle = `${bankName} · ${parts[0]}`
            partyName = parts[0].replace(/^To:\s*/i, '')
            displayRemark = parts.slice(1).join(' · ')
          } else {
            subtitle = `${bankName} · ${cleanRef}`
            partyName = cleanRef.replace(/^To:\s*/i, '')
            displayRemark = cleanRef
          }
          partyType = 'Personal Account'
        }
      }

      return {
        id: `cp-${cp.id}`,
        rawId: cp.id,
        type: isDebit ? 'debit' : 'credit',
        title,
        category,
        subtitle,
        amount: numAmount,
        formattedAmount: isDebit ? `−₹${numAmount.toLocaleString('en-IN')}` : `+₹${numAmount.toLocaleString('en-IN')}`,
        rawTimestamp: parsedTime.rawTimestamp,
        date: parsedTime.date,
        dateTime: parsedTime.dateTime,
        status: cp.status || 'Completed',
        bankAccountId,
        bankName,
        accountNumber: isCash ? 'CASH' : (cp.account_number || ''),
        siteId: cp.site_id || null,
        siteName: cp.site_name || '',
        siteLocation: cp.site_location || '',
        partyName,
        partyType,
        paymentMethod: cp.payment_method || (isCash ? 'Cash' : 'Bank Transfer'),
        referenceId: cp.reference || (cp.consulting_id ? `CONSULTING-REF-${String(cp.consulting_id).padStart(4, '0')}` : `TXN-CP-${String(cp.id).padStart(4, '0')}`),
        remark: displayRemark || cp.reference || cp.title || '',
        isInternalTransfer: Boolean(isInternalTransfer),
        balanceAfter: null,
      }
    })

    // 5. Map expenses into standardized transaction objects
    const debitTxns = expenses.map((e) => {
      const numAmount = Number(e.amount || 0)
      const parsedTime = formatActualDateTime(e.created_at_str, e.payment_date_str)
      const isMaterial = Boolean(e.applied_to_material)
      const cat = (e.category || '').trim()
      const isLabour = cat.toLowerCase().includes('labour')
      const supplierParty = e.supplier_company || e.supplier_name || ''
      const hasRealAccount = e.bank_account_id && bankMap.has(String(e.bank_account_id))
      const isCash = !hasRealAccount && (!e.bank_account_id || String(e.bank_account_id) === 'cash' || String(e.payment_method || '').toLowerCase() === 'cash')
      const bankAccountId = isCash ? 'cash' : (e.bank_account_id || null)
      const bankName = isCash ? 'Cash' : (e.bank_name || (e.bank_account_id ? bankMap.get(String(e.bank_account_id))?.bank_name : null) || (e.payment_method || 'Direct Payment'))

      let title = 'Daily Site Expense'
      let category = cat || 'Daily Expense'
      let subtitle = ''
      let partyName = ''
      let partyType = null

      const isPartialPayment = Boolean(e.notes && e.notes !== 'Initial Expense Payment')

      if (isPartialPayment) {
        title = 'Expense Payment'
        category = cat || 'Expense Payment'
        partyName = supplierParty || e.site_name || 'Expense Payment'
        partyType = e.supplier_id ? 'Supplier' : 'Expense'
        subtitle = `${category} · ${e.site_name || 'Construction Site'}`
      } else if (isMaterial) {
        title = 'Material Purchase'
        category = cat || 'Material'
        partyName = supplierParty || 'Material Supplier'
        partyType = 'Supplier'
        subtitle = `${category} · ${partyName}`
      } else if (isLabour) {
        title = 'Daily Site Expense'
        category = 'Labour'
        partyName = 'Labour Payment'
        partyType = 'Labour'
        subtitle = `${e.site_name || 'Construction Site'} · Labour Payment`
      } else if (e.supplier_id) {
        title = 'Supplier Payment'
        category = cat || 'Supplier'
        partyName = supplierParty || 'Supplier'
        partyType = 'Supplier'
        subtitle = `${category} · ${partyName}`
      } else {
        title = 'Daily Site Expense'
        category = cat || 'General'
        partyName = e.site_name || 'Site'
        partyType = 'Site'
        subtitle = `${e.site_name || 'Construction Site'} · ${category}`
      }

      return {
        id: `ep-${e.id}`,
        rawId: e.id,
        type: 'debit',
        title,
        category,
        subtitle,
        amount: numAmount,
        formattedAmount: `−₹${numAmount.toLocaleString('en-IN')}`,
        rawTimestamp: parsedTime.rawTimestamp,
        date: parsedTime.date,
        dateTime: parsedTime.dateTime,
        status: e.status === 'Paid' || e.status === 'Partial' ? 'Completed' : 'Pending',
        bankAccountId,
        bankName,
        accountNumber: isCash ? 'CASH' : (e.account_number || ''),
        siteId: e.site_id || null,
        siteName: e.site_name || '',
        siteLocation: e.site_location || '',
        partyName,
        partyType,
        paymentMethod: e.payment_method || (isCash ? 'Cash' : 'Bank Transfer'),
        referenceId: (e.remark && e.remark.trim()) || `TXN-EXP-${String(e.id).padStart(4, '0')}`,
        remark: e.remark || e.notes || '',
        balanceAfter: null,
      }
    })

    // 5b. Map worker initial advance payments into standardized transaction objects
    const workerAdvanceTxns = workerInitialAdvances.map((wp) => {
      const numAmount = Number(wp.amount || 0)
      const pDate = (wp.payment_date_str || '').slice(0, 10)
      const cTime = (wp.created_at_str || '').slice(11, 19) || '12:00:00'
      const parsedTime = formatActualDateTime(`${pDate} ${cTime}`, wp.payment_date_str)
      const title = 'Worker Advance Payment'
      const hasRealAccount = wp.bank_account_id && bankMap.has(String(wp.bank_account_id))
      const isCash = !hasRealAccount && (!wp.bank_account_id || String(wp.bank_account_id) === 'cash' || String(wp.remarks || '').toLowerCase().includes('cash'))
      const bankAccountId = isCash ? 'cash' : (wp.bank_account_id || null)
      const bankName = isCash ? 'Cash' : (wp.bank_name || (wp.bank_account_id ? bankMap.get(String(wp.bank_account_id))?.bank_name : null) || 'Bank Account')
      const tradeText = wp.trade ? ` (${wp.trade})` : ''
      const subtitle = `${wp.worker_name}${tradeText} · ${bankName}`
      const defaultDesc = `Worker Advance Payment - ${wp.worker_name}`
      const description = wp.remarks && wp.remarks.trim() ? `${defaultDesc} (${wp.remarks.trim()})` : defaultDesc

      return {
        id: `labour-init-${wp.id}`,
        rawId: wp.id,
        type: 'debit',
        title,
        category: 'Worker Advance',
        subtitle,
        amount: numAmount,
        formattedAmount: `−₹${numAmount.toLocaleString('en-IN')}`,
        rawTimestamp: parsedTime.rawTimestamp,
        date: parsedTime.date,
        dateTime: parsedTime.dateTime,
        status: 'Completed',
        bankAccountId,
        bankName,
        accountNumber: isCash ? 'CASH' : (wp.account_number || ''),
        siteId: wp.site_id || null,
        siteName: wp.site_name || '',
        siteLocation: wp.site_location || '',
        workerId: wp.id,
        partyName: wp.worker_name || 'Worker',
        partyType: 'Worker',
        paymentMethod: isCash ? 'Cash' : 'Bank Transfer',
        referenceId: `TXN-WRK-INIT-${String(wp.id).padStart(4, '0')}`,
        remark: description,
        balanceAfter: null,
      }
    })

    // 5c. Map recorded worker payments into standardized transaction objects
    const workerWageTxns = workerRecordedPayments.map((wp) => {
      const numAmount = Number(wp.amount || 0)
      const pDate = (wp.payment_date_str || '').slice(0, 10)
      const cTime = (wp.created_at_str || '').slice(11, 19) || '12:00:00'
      const parsedTime = formatActualDateTime(`${pDate} ${cTime}`, wp.payment_date_str)
      const pType = wp.payment_type || 'Wage Payment'
      const title = pType === 'Advance Payment'
        ? 'Worker Advance Payment'
        : pType === 'Final Settlement'
        ? 'Worker Final Settlement'
        : 'Worker Wage Payment'
      const hasRealAccount = wp.bank_account_id && bankMap.has(String(wp.bank_account_id))
      const isCash = !hasRealAccount && (!wp.bank_account_id || String(wp.bank_account_id) === 'cash' || String(wp.payment_method || '').toLowerCase() === 'cash')
      const bankAccountId = isCash ? 'cash' : (wp.bank_account_id || null)
      const bankName = isCash ? 'Cash' : (wp.bank_name || (wp.bank_account_id ? bankMap.get(String(wp.bank_account_id))?.bank_name : null) || 'Bank Account')
      const tradeText = wp.trade ? ` (${wp.trade})` : ''
      const subtitle = `${wp.worker_name}${tradeText} · ${bankName}`
      const defaultDesc = `${title} - ${wp.worker_name}`
      const description = wp.remarks && wp.remarks.trim() ? `${defaultDesc} (${wp.remarks.trim()})` : defaultDesc

      return {
        id: `wp-${wp.id}`,
        rawId: wp.id,
        type: 'debit',
        title,
        category: title,
        subtitle,
        amount: numAmount,
        formattedAmount: `−₹${numAmount.toLocaleString('en-IN')}`,
        rawTimestamp: parsedTime.rawTimestamp,
        date: parsedTime.date,
        dateTime: parsedTime.dateTime,
        status: 'Completed',
        bankAccountId,
        bankName,
        accountNumber: isCash ? 'CASH' : (wp.account_number || ''),
        siteId: wp.site_id || null,
        siteName: wp.site_name || '',
        siteLocation: wp.site_location || '',
        workerId: wp.worker_id,
        paymentRecordId: wp.id,
        partyName: wp.worker_name || 'Worker',
        partyType: 'Worker',
        paymentMethod: wp.payment_method || (isCash ? 'Cash' : 'Bank Transfer'),
        referenceId: wp.reference_id || `TXN-WRK-${String(wp.id).padStart(4, '0')}`,
        remark: description,
        balanceAfter: null,
      }
    })

    // 5d. Map cash table entries into standardized credit transactions
    const cashAddedTxns = cashRows.map((c) => {
      const numAmount = Number(c.amount || 0)
      const parsedTime = formatActualDateTime(c.created_at_str, c.payment_date_str)
      return {
        id: `cash-${c.id}`,
        rawId: c.id,
        type: 'credit',
        title: 'Cash Added',
        category: 'Cash Account',
        subtitle: 'Cash in Hand · Cash Deposit',
        amount: numAmount,
        formattedAmount: `+₹${numAmount.toLocaleString('en-IN')}`,
        rawTimestamp: parsedTime.rawTimestamp,
        date: parsedTime.date,
        dateTime: parsedTime.dateTime,
        status: 'Completed',
        bankAccountId: 'cash',
        bankName: 'Cash',
        accountNumber: 'CASH',
        partyName: 'Cash in Hand',
        partyType: 'Cash Account',
        paymentMethod: 'Cash',
        referenceId: `TXN-CSH-${String(c.id).padStart(4, '0')}`,
        remark: c.description || 'Cash Added',
        balanceAfter: null,
      }
    })

    // 6. Combine all transactions and calculate accurate running balance per bank account
    const allCombined = [...creditTxns, ...debitTxns, ...workerAdvanceTxns, ...workerWageTxns, ...cashAddedTxns]

    // Calculate running balance separately for each bank account
    for (const b of bankRows) {
      const bId = b.id
      const currentBal = Number(b.balance || 0)
      const bTxns = allCombined
        .filter((t) => String(t.bankAccountId) === String(bId))
        .sort((a, b) => a.rawTimestamp - b.rawTimestamp || a.rawId - b.rawId)

      // Step backwards from current balance so the latest transaction ends exactly at current balance
      let running = currentBal
      for (let i = bTxns.length - 1; i >= 0; i--) {
        bTxns[i].balanceAfter = running
        if (bTxns[i].type === 'credit') {
          running = Math.max(0, running - bTxns[i].amount)
        } else {
          running += bTxns[i].amount
        }
      }
    }

    // Calculate running balance for Cash account
    const cashSummary = await calculateLiveCashSummary(pool)
    const cashTxns = allCombined
      .filter((t) => String(t.bankAccountId) === 'cash')
      .sort((a, b) => a.rawTimestamp - b.rawTimestamp || a.rawId - b.rawId)

    let runningCash = cashSummary.balance
    for (let i = cashTxns.length - 1; i >= 0; i--) {
      cashTxns[i].balanceAfter = runningCash
      if (cashTxns[i].type === 'credit') {
        runningCash = Math.max(0, runningCash - cashTxns[i].amount)
      } else {
        runningCash += cashTxns[i].amount
      }
    }

    // 7. Sort newest first
    allCombined.sort((a, b) => b.rawTimestamp - a.rawTimestamp || b.rawId - a.rawId)

    // 8. Apply filtering if query params are provided
    let filtered = allCombined

    if (bankAccountId && bankAccountId !== 'all') {
      filtered = filtered.filter((t) => String(t.bankAccountId) === String(bankAccountId))
    }

    if (type && type !== 'all') {
      const targetType = type === 'received' || type === 'credit' ? 'credit' : 'debit'
      filtered = filtered.filter((t) => t.type === targetType)
    }

    if (startDate) {
      filtered = filtered.filter((t) => t.date >= startDate)
    }
    if (endDate) {
      filtered = filtered.filter((t) => t.date <= endDate)
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase()
      filtered = filtered.filter((t) =>
        t.title.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        t.siteName.toLowerCase().includes(q) ||
        t.partyName.toLowerCase().includes(q) ||
        t.referenceId.toLowerCase().includes(q) ||
        t.remark.toLowerCase().includes(q) ||
        t.bankName.toLowerCase().includes(q)
      )
    }

    if (limit && !isNaN(Number(limit))) {
      filtered = filtered.slice(0, Number(limit))
    }

    // Calculate totals for quick summary (Internal bank-to-bank transfers do not inflate income or expenses)
    const totalReceived = filtered.filter((t) => t.type === 'credit' && !t.isInternalTransfer).reduce((sum, t) => sum + t.amount, 0)
    const totalSent = filtered.filter((t) => t.type === 'debit' && !t.isInternalTransfer).reduce((sum, t) => sum + t.amount, 0)

    res.json({
      success: true,
      count: filtered.length,
      summary: {
        totalReceived,
        totalSent,
        netBalance: totalReceived - totalSent,
      },
      transactions: filtered,
    })
  } catch (error) {
    next(error)
  }
}

/**
 * POST /api/bank-accounts/transfer
 * Execute bank transfer:
 * Case 1: Bank-to-Bank Transfer (Deduct From, Credit To, log both debit & credit)
 * Case 2: Transfer to Other Account / Personal (Deduct From, log single debit)
 */
export const transferFunds = async (req, res, next) => {
  const pool = getPool()
  const conn = await pool.getConnection()
  try {
    const {
      date,
      fromBankId,
      toBankId,
      otherAccount,
      amount,
      remark,
    } = req.body

    const cleanDate = date ? new Date(date).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)
    const numAmount = Number(amount)

    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ error: 'Please enter a valid transfer amount greater than zero.' })
    }

    if (!fromBankId) {
      return res.status(400).json({ error: 'Please select a From bank account.' })
    }

    const cleanOther = (otherAccount || '').trim()
    const hasToBank = Boolean(toBankId)
    const hasOther = Boolean(cleanOther)

    if (!hasToBank && !hasOther) {
      return res.status(400).json({ error: 'Please select a destination To bank or enter an Other Account.' })
    }

    if (hasToBank && hasOther) {
      return res.status(400).json({ error: 'Please select either a destination To bank or an Other Account, not both.' })
    }

    const isFromCash = String(fromBankId || '').toLowerCase() === 'cash'
    const isToCash = hasToBank && String(toBankId || '').toLowerCase() === 'cash'

    if (hasToBank && String(fromBankId).toLowerCase() === String(toBankId).toLowerCase()) {
      return res.status(400).json({ error: 'From and To bank accounts cannot be the same.' })
    }

    await conn.beginTransaction()

    let fromBankName = 'Cash'
    let fromBankMasked = ''
    let fromBankIdVal = null

    if (isFromCash) {
      const cashSummary = await calculateLiveCashSummary(conn)
      const cashBalance = Number(cashSummary.balance || 0)
      if (cashBalance < numAmount) {
        await conn.rollback()
        return res.status(400).json({
          error: `Insufficient cash balance. Available: ₹${Math.round(cashBalance).toLocaleString('en-IN')}, Requested: ₹${Math.round(numAmount).toLocaleString('en-IN')}.`,
        })
      }
    } else {
      const [fromRows] = await conn.query(
        'SELECT id, bank_name, account_number, balance FROM bank_accounts WHERE id = ? AND is_active = 1 FOR UPDATE',
        [fromBankId]
      )
      if (fromRows.length === 0) {
        await conn.rollback()
        return res.status(404).json({ error: 'From bank account not found or is inactive.' })
      }
      const fromBank = fromRows[0]
      fromBankName = fromBank.bank_name
      fromBankMasked = fromBank.account_number ? ` (•••• ${String(fromBank.account_number).slice(-4)})` : ''
      fromBankIdVal = fromBank.id
      const fromBalance = Number(fromBank.balance || 0)

      if (fromBalance < numAmount) {
        await conn.rollback()
        return res.status(400).json({
          error: `Insufficient balance in ${fromBank.bank_name}. Available: ₹${Math.round(fromBalance).toLocaleString('en-IN')}, Requested: ₹${Math.round(numAmount).toLocaleString('en-IN')}.`,
        })
      }

      // Deduct from From Bank
      await conn.query('UPDATE bank_accounts SET balance = balance - ? WHERE id = ?', [numAmount, fromBank.id])
    }

    const cleanRemark = (remark || '').trim()

    if (hasToBank) {
      // ── Case 1: Internal Account Transfer (Bank-to-Bank, Bank-to-Cash, Cash-to-Bank) ──
      let toBankName = 'Cash'
      let toBankMasked = ''
      let toBankIdVal = null

      if (isToCash) {
        // No bank_accounts row update needed for Cash; client_payments record handles cash ledger atomically
      } else {
        const [toRows] = await conn.query(
          'SELECT id, bank_name, account_number, balance FROM bank_accounts WHERE id = ? AND is_active = 1 FOR UPDATE',
          [toBankId]
        )
        if (toRows.length === 0) {
          await conn.rollback()
          return res.status(404).json({ error: 'To bank account not found or is inactive.' })
        }
        const toBank = toRows[0]
        toBankName = toBank.bank_name
        toBankMasked = toBank.account_number ? ` (•••• ${String(toBank.account_number).slice(-4)})` : ''
        toBankIdVal = toBank.id

        // Credit to To Bank
        await conn.query('UPDATE bank_accounts SET balance = balance + ? WHERE id = ?', [numAmount, toBank.id])
      }

      const fromRef = `[TRANSFER-INTERNAL] To: ${toBankName}${toBankMasked}${cleanRemark ? ` · ${cleanRemark}` : ''}`
      const toRef = `[TRANSFER-INTERNAL] From: ${fromBankName}${fromBankMasked}${cleanRemark ? ` · ${cleanRemark}` : ''}`

      // Insert Debit record for From Account (bank_account_id is null if cash)
      await conn.query(`
        INSERT INTO client_payments
          (client_id, site_id, bank_account_id, amount, payment_date, title, payment_method, reference, status, type)
        VALUES (NULL, NULL, ?, ?, ?, 'Bank Transfer - Sent', ?, ?, 'Completed', 'debit')
      `, [fromBankIdVal, numAmount, cleanDate, isFromCash ? 'Cash' : 'Bank Transfer', fromRef])

      // Insert Credit record for To Account (bank_account_id is null if cash)
      await conn.query(`
        INSERT INTO client_payments
          (client_id, site_id, bank_account_id, amount, payment_date, title, payment_method, reference, status, type)
        VALUES (NULL, NULL, ?, ?, ?, 'Bank Transfer - Received', ?, ?, 'Completed', 'credit')
      `, [toBankIdVal, numAmount, cleanDate, isToCash ? 'Cash' : 'Bank Transfer', toRef])

      await conn.commit()

      res.status(201).json({
        success: true,
        message: `Successfully transferred ₹${numAmount.toLocaleString('en-IN')} from ${fromBankName} to ${toBankName}.`,
      })
    } else {
      // ── Case 2: Transfer to Other Account (Personal Account) ──
      const otherRef = `[TRANSFER-OTHER] To: ${cleanOther}${cleanRemark ? ` · ${cleanRemark}` : ''}`

      // Insert Debit record for From Account
      await conn.query(`
        INSERT INTO client_payments
          (client_id, site_id, bank_account_id, amount, payment_date, title, payment_method, reference, status, type)
        VALUES (NULL, NULL, ?, ?, ?, 'Bank Transfer - Other Account', ?, ?, 'Completed', 'debit')
      `, [fromBankIdVal, numAmount, cleanDate, isFromCash ? 'Cash' : 'Bank Transfer', otherRef])

      await conn.commit()

      res.status(201).json({
        success: true,
        message: `Successfully transferred ₹${numAmount.toLocaleString('en-IN')} from ${fromBankName} to ${cleanOther}.`,
      })
    }
  } catch (error) {
    await conn.rollback()
    next(error)
  } finally {
    conn.release()
  }
}

// ── Delete All Transaction History ──────────────────────────────────────────
export const deleteAllTransactions = async (_req, res, next) => {
  const pool = getPool()
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    // Delete all payment/transaction records (does NOT touch worker registrations or bank accounts)
    await conn.execute('DELETE FROM worker_payments')
    await conn.execute('DELETE FROM expense_payments')
    await conn.execute('DELETE FROM client_payments')
    await conn.execute('DELETE FROM cash')
    await conn.commit()
    return res.json({ success: true, message: 'All transaction history has been deleted.' })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
}
