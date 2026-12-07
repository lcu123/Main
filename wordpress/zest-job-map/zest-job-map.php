<?php
/**
 * Plugin Name: Zest Job Map
 * Description: Turns finished FieldRoutes visits with photos into job cards the office approves, then shows them on a map and in feeds.
 * Version: 0.3.0
 * Requires PHP: 7.4
 * Author: Zest Lawn & Pest
 * Text Domain: zest-job-map
 *
 * Phase 1: pull from FieldRoutes, privacy scrub, office queue and review.
 * Phase 2: job cards, map and count line as shortcodes for Elementor pages, with schema.
 *
 * Keys live in wp-config.php, never in the database:
 *   define( 'ZJM_FR_BASE_URL', 'https://zestlawnpest.fieldroutes.com' );
 *   define( 'ZJM_FR_AUTH_KEY', '...' );
 *   define( 'ZJM_FR_AUTH_TOKEN', '...' );
 *   define( 'ZJM_FR_OFFICE_ID', 1 );   // optional
 */

defined( 'ABSPATH' ) || exit;

define( 'ZJM_VERSION', '0.3.0' );
define( 'ZJM_FILE', __FILE__ );
define( 'ZJM_DIR', plugin_dir_path( __FILE__ ) );
define( 'ZJM_CAP', 'zjm_approve_jobs' );
define( 'ZJM_CRON_HOOK', 'zjm_hourly_pull' );

require_once ZJM_DIR . 'includes/class-zjm-settings.php';
require_once ZJM_DIR . 'includes/class-zjm-post-types.php';
require_once ZJM_DIR . 'includes/class-zjm-privacy.php';
require_once ZJM_DIR . 'includes/class-zjm-fr-client.php';
require_once ZJM_DIR . 'includes/class-zjm-photos.php';
require_once ZJM_DIR . 'includes/class-zjm-pull.php';
require_once ZJM_DIR . 'includes/class-zjm-admin.php';
require_once ZJM_DIR . 'includes/class-zjm-display.php';
require_once ZJM_DIR . 'includes/class-zjm-ai.php';
require_once ZJM_DIR . 'includes/class-zjm-stats.php';
require_once ZJM_DIR . 'includes/class-zjm-daily.php';
require_once ZJM_DIR . 'includes/class-zjm-feeds.php';
require_once ZJM_DIR . 'includes/class-zjm-gbp.php';

ZJM_Post_Types::init();
ZJM_Admin::init();
ZJM_Display::init();
ZJM_AI::init();
ZJM_Stats::init();
ZJM_Daily::init();
ZJM_Feeds::init();
ZJM_GBP::init();

add_action( ZJM_CRON_HOOK, array( 'ZJM_Pull', 'run_cron' ) );
add_action( ZJM_Pull::MORE_HOOK, array( 'ZJM_Pull', 'run_more' ) );
add_filter( 'wp_generate_attachment_metadata', array( 'ZJM_Photos', 'tag_sizes' ), 20, 2 );

register_activation_hook( __FILE__, 'zjm_activate' );
register_deactivation_hook( __FILE__, 'zjm_deactivate' );

/**
 * Activation: permission, sync log table, hourly pull.
 * The hourly event is also run by a real server cron hitting wp-cron.php (see README), not page visits.
 */
function zjm_activate() {
	foreach ( array( 'administrator', 'editor' ) as $role_name ) {
		$role = get_role( $role_name );
		if ( $role ) {
			$role->add_cap( ZJM_CAP );
		}
	}
	ZJM_Post_Types::register();
	ZJM_Pull::create_log_table();
	if ( ! wp_next_scheduled( ZJM_CRON_HOOK ) ) {
		wp_schedule_event( time() + 300, 'hourly', ZJM_CRON_HOOK );
	}
	ZJM_Settings::seed_defaults();
	ZJM_Daily::ensure_scheduled();
	ZJM_Feeds::key();
	ZJM_Feeds::register();
	flush_rewrite_rules( false );
}

function zjm_deactivate() {
	wp_clear_scheduled_hook( ZJM_CRON_HOOK );
	wp_clear_scheduled_hook( ZJM_Pull::MORE_HOOK );
	wp_clear_scheduled_hook( ZJM_Daily::HOOK );
}
