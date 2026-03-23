import { Users } from '../../models/users.js';

async function getSiteRole(userId) {
	if (!userId) return null;
	const user = await Users.findByPk(userId, { attributes: ['site_role'] });
	return user?.site_role || null;
}

function isSiteAdmin(siteRole) { return siteRole === 'admin'; }
function isSiteMod(siteRole) { return siteRole === 'mod' || siteRole === 'admin'; }

export { getSiteRole, isSiteAdmin, isSiteMod };
