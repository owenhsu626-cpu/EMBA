export const depositExemptGroups = ['師長', '貴賓', '認桌方案'];
export const isDepositExempt = group => depositExemptGroups.includes(group);
export const attendeeTypeLabels = {
 alumni: '校友／在校生',
 teacher: '師長',
 guest: '貴賓',
};
export const individualAttendeeTypes = ['teacher', 'guest'];
export const tableAttendeeTypes = ['guest', 'alumni', 'teacher'];
export function requiresDeposit(data) {
 if (data.registrationType === 'table') return false;
 // Preserve historic deposits for registrations made before this category was retired.
 if (data.attendeeType === 'alumni_association') return true;
 if (data.attendeeType) return data.attendeeType === 'alumni';
 // Preserve the original fee status for registrations created before attendeeType existed.
 return data.group === '校友會貴賓' ? false : !isDepositExempt(data.group);
}
export function fees(data) {
 const table = data.registrationType === 'table' ? 20000 * Number(data.tableCount || 1) : 0;
 const deposit = requiresDeposit(data) ? 1000 : 0;
 const companions = !table && data.companion ? Number(data.companionCount || 0) * 2500 : 0;
 const sponsorship = data.sponsor && data.sponsorPlan !== 'product' ? Number(data.sponsorAmount || 0) : 0;
 return {deposit, companions, sponsorship, table, total: table + deposit + companions + sponsorship};
}

export function needsCashRefund(data){return requiresDeposit(data)&&data.depositChoice==='全額現場退還（現金）';}
export function refundLabel(record){return !needsCashRefund(record.data)?'免退還':record.deposit_status==='cash'?'已退還':'未退還';}
