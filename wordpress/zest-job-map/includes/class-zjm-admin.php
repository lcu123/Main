<?php
/**
 * Office screens: the queue of jobs waiting, the review screen, and the pull log.
 * Every action needs the zjm_approve_jobs permission and a nonce.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_Admin {

	const SLUG = 'zjm-jobs';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_post_zjm_save', array( __CLASS__, 'handle_save' ) );
		add_action( 'admin_post_zjm_pull_now', array( __CLASS__, 'handle_pull_now' ) );
		add_action( 'admin_post_zjm_settings', array( __CLASS__, 'handle_settings' ) );
		add_action( 'admin_head', array( __CLASS__, 'css' ) );
	}

	public static function menu() {
		$count = (int) wp_count_posts( ZJM_Post_Types::TYPE )->pending;
		$badge = $count ? ' <span class="awaiting-mod">' . $count . '</span>' : '';
		add_menu_page( __( 'Jobs', 'zest-job-map' ), __( 'Jobs', 'zest-job-map' ) . $badge, ZJM_CAP, self::SLUG, array( __CLASS__, 'page_queue' ), 'dashicons-location-alt', 26 );
		add_submenu_page( self::SLUG, __( 'Queue', 'zest-job-map' ), __( 'Queue', 'zest-job-map' ), ZJM_CAP, self::SLUG, array( __CLASS__, 'page_queue' ) );
		add_submenu_page( self::SLUG, __( 'Pull log', 'zest-job-map' ), __( 'Pull log', 'zest-job-map' ), ZJM_CAP, 'zjm-log', array( __CLASS__, 'page_log' ) );
		add_submenu_page( self::SLUG, __( 'Settings', 'zest-job-map' ), __( 'Settings', 'zest-job-map' ), 'manage_options', 'zjm-settings', array( __CLASS__, 'page_settings' ) );
		add_submenu_page( self::SLUG, __( 'Review job', 'zest-job-map' ), __( 'Review job', 'zest-job-map' ), ZJM_CAP, 'zjm-review', array( __CLASS__, 'page_review' ) );
		remove_submenu_page( self::SLUG, 'zjm-review' ); // reached from the queue only
	}

	public static function css() {
		$screen = get_current_screen();
		if ( ! $screen || false === strpos( $screen->id, 'zjm' ) ) {
			return;
		}
		echo '<style>
			.zjm-thumbs img{width:64px;height:48px;object-fit:cover;margin-right:4px;border-radius:3px}
			.zjm-flag{display:inline-block;background:#f0f0f1;border-radius:3px;padding:1px 6px;margin:1px;font-size:12px}
			.zjm-flag.warn{background:#fcf0d1}
			.zjm-grid{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:24px;max-width:1400px}
			.zjm-box{background:#fff;border:1px solid #dcdcde;border-radius:4px;padding:16px;margin-bottom:16px}
			.zjm-box h2{margin-top:0;font-size:15px}
			.zjm-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
			.zjm-photo{border:1px solid #dcdcde;border-radius:4px;padding:8px}
			.zjm-photo img{width:100%;height:130px;object-fit:cover;border-radius:3px}
			.zjm-photo input[type=text]{width:100%}
			.zjm-field{margin-bottom:12px}.zjm-field label.t{display:block;font-weight:600;margin-bottom:4px}
			.zjm-field input[type=text],.zjm-field textarea,.zjm-field select{width:100%}
			.zjm-notes{white-space:pre-wrap;background:#f6f7f7;padding:8px;border-radius:3px}
			.zjm-buttons .button{margin-right:6px}
		</style>';
	}

	/* ---------- Queue ---------- */

	public static function page_queue() {
		self::need_cap();
		$tabs   = ZJM_Post_Types::tabs();
		$status = isset( $_GET['status'] ) && isset( $tabs[ $_GET['status'] ] ) ? sanitize_key( $_GET['status'] ) : 'pending'; // phpcs:ignore WordPress.Security.NonceVerification
		$counts = wp_count_posts( ZJM_Post_Types::TYPE );
		$jobs   = get_posts(
			array(
				'post_type'      => ZJM_Post_Types::TYPE,
				'post_status'    => 'pending' === $status ? array( 'pending', 'draft' ) : $status,
				'posts_per_page' => 200,
				'orderby'        => 'date',
				'order'          => 'pending' === $status ? 'ASC' : 'DESC', // oldest waiting first
			)
		);

		echo '<div class="wrap"><h1>' . esc_html__( 'Jobs', 'zest-job-map' ) . '</h1>';
		self::notice();
		self::pull_line();
		self::hub_note();

		echo '<ul class="subsubsub">';
		$links = array();
		foreach ( $tabs as $key => $label ) {
			$n = isset( $counts->$key ) ? (int) $counts->$key : 0;
			if ( 'pending' === $key ) {
				$n += (int) $counts->draft;
			}
			$links[] = sprintf(
				'<li><a href="%s"%s>%s <span class="count">(%d)</span></a>',
				esc_url( admin_url( 'admin.php?page=' . self::SLUG . '&status=' . $key ) ),
				$key === $status ? ' class="current"' : '',
				esc_html( $label ),
				$n
			);
		}
		echo implode( ' | </li>', $links ) . '</li></ul>'; // phpcs:ignore WordPress.Security.EscapeOutput
		echo '<table class="widefat striped" style="clear:both"><thead><tr>';
		foreach ( array( 'Photos', 'Service', 'Area', 'Tech', 'Visit', 'Waiting', 'Flags', 'Review', '' ) as $h ) {
			echo '<th>' . esc_html( $h ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		if ( ! $jobs ) {
			echo '<tr><td colspan="9">' . esc_html__( 'Nothing here.', 'zest-job-map' ) . '</td></tr>';
		}
		foreach ( $jobs as $job ) {
			$m      = self::meta( $job->ID );
			$photos = (array) $m['zjm_photo_ids'];
			$thumbs = '';
			foreach ( array_slice( $photos, 0, 3 ) as $pid ) {
				$thumbs .= wp_get_attachment_image( (int) $pid, 'thumbnail' );
			}
			$service = wp_get_object_terms( $job->ID, 'zjm_service', array( 'fields' => 'names' ) );
			$area    = $m['zjm_neighborhood'] && $m['zjm_neighborhood'] !== $m['zjm_city_name'] ? $m['zjm_neighborhood'] . ', ' . $m['zjm_city_name'] : $m['zjm_city_name'];
			$review  = $m['zjm_review_stars'] ? str_repeat( '★', (int) $m['zjm_review_stars'] ) : '—';
			$url     = admin_url( 'admin.php?page=zjm-review&job=' . $job->ID );
			echo '<tr>';
			echo '<td class="zjm-thumbs">' . $thumbs . ( count( $photos ) > 3 ? ' +' . ( count( $photos ) - 3 ) : '' ) . '</td>'; // phpcs:ignore WordPress.Security.EscapeOutput
			echo '<td>' . esc_html( implode( ', ', is_array( $service ) ? $service : array() ) ) . ( 'draft' === $job->post_status ? ' <em>(draft)</em>' : '' ) . '</td>';
			echo '<td>' . esc_html( $area ) . '</td>';
			echo '<td>' . esc_html( $m['zjm_tech_first'] ) . '</td>';
			echo '<td>' . esc_html( $m['zjm_visit_date'] ) . '</td>';
			echo '<td>' . esc_html( human_time_diff( get_post_time( 'U', true, $job ) ) ) . '</td>';
			echo '<td>' . self::flags_html( $m['_zjm_flags'] ) . '</td>'; // phpcs:ignore WordPress.Security.EscapeOutput
			echo '<td>' . esc_html( $review ) . '</td>';
			echo '<td><a class="button" href="' . esc_url( $url ) . '">' . esc_html( 'pending' === $status ? __( 'Review', 'zest-job-map' ) : __( 'Open', 'zest-job-map' ) ) . '</a></td>';
			echo '</tr>';
		}
		echo '</tbody></table></div>';
	}

	private static function pull_line() {
		$last = ZJM_Settings::get( 'last_run' );
		echo '<p>';
		if ( ! ZJM_Settings::fr_configured() ) {
			echo '<strong>' . esc_html__( 'FieldRoutes keys are not in wp-config.php yet, so nothing is pulled.', 'zest-job-map' ) . '</strong> ';
		}
		echo esc_html( $last ? sprintf( __( 'Last pull: %s ago.', 'zest-job-map' ), human_time_diff( strtotime( $last ), current_time( 'timestamp' ) ) ) : __( 'No pull yet.', 'zest-job-map' ) );
		if ( ZJM_Pull::running() ) {
			echo ' <strong>' . esc_html__( 'A pull is running now.', 'zest-job-map' ) . '</strong>';
		} elseif ( wp_next_scheduled( ZJM_Pull::MORE_HOOK ) ) {
			echo ' ' . esc_html__( 'Another run is lined up.', 'zest-job-map' );
		}
		echo '</p><form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="margin-bottom:8px">';
		wp_nonce_field( 'zjm_pull_now' );
		echo '<input type="hidden" name="action" value="zjm_pull_now"><button class="button">' . esc_html__( 'Pull now', 'zest-job-map' ) . '</button></form>';
	}

	/** Cities with live jobs but no hub page in Settings: a sign a new Elementor page is worth making. */
	private static function hub_note() {
		$terms = get_terms( array( 'taxonomy' => 'zjm_city', 'hide_empty' => false ) );
		$need  = array();
		foreach ( is_wp_error( $terms ) ? array() : $terms as $t ) {
			if ( ZJM_Settings::has_hub( $t->name ) ) {
				continue;
			}
			$q = new WP_Query( array( 'post_type' => ZJM_Post_Types::TYPE, 'post_status' => 'publish', 'posts_per_page' => 1, 'fields' => 'ids', 'tax_query' => array( array( 'taxonomy' => 'zjm_city', 'terms' => $t->term_id ) ) ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
			if ( $q->found_posts >= (int) ZJM_Settings::get( 'min_jobs' ) ) {
				$need[] = sprintf( '%s (%d live jobs)', $t->name, $q->found_posts );
			}
		}
		if ( $need ) {
			echo '<div class="notice notice-info"><p>' . esc_html( 'No hub page yet for: ' . implode( ', ', $need ) . '. Make a "Recent jobs in …" page in Elementor, then add it under Jobs → Settings. Until then these jobs link to Recent Work.' ) . '</p></div>';
		}
	}

	public static function handle_pull_now() {
		self::need_cap();
		check_admin_referer( 'zjm_pull_now' );
		if ( ! ZJM_Settings::fr_configured() ) {
			self::back( admin_url( 'admin.php?page=' . self::SLUG ), 'FieldRoutes keys are not in wp-config.php yet.', true );
		}
		ZJM_Pull::schedule_more( 0 ); // runs in the background; nobody waits on photo copies
		self::back( admin_url( 'admin.php?page=' . self::SLUG ), 'Pull started in the background. New jobs show here in a minute or two; the Pull log has the details.' );
	}

	/* ---------- Review ---------- */

	public static function page_review() {
		self::need_cap();
		$job = isset( $_GET['job'] ) ? get_post( (int) $_GET['job'] ) : null; // phpcs:ignore WordPress.Security.NonceVerification
		if ( ! $job || ZJM_Post_Types::TYPE !== $job->post_type ) {
			wp_die( esc_html__( 'Job not found.', 'zest-job-map' ) );
		}
		$m        = self::meta( $job->ID );
		$all      = (array) get_post_meta( $job->ID, '_zjm_all_photo_ids', true );
		$chosen   = array_map( 'intval', (array) $m['zjm_photo_ids'] );
		$cover    = $chosen ? $chosen[0] : 0;
		$service  = wp_get_object_terms( $job->ID, 'zjm_service', array( 'fields' => 'names' ) );
		$service  = $service && ! is_wp_error( $service ) ? $service[0] : '';
		$pests    = wp_get_object_terms( $job->ID, 'zjm_pest', array( 'fields' => 'names' ) );
		$services = array();
		foreach ( ZJM_Settings::get( 'service_map' ) as $rule ) {
			if ( 'skip' !== $rule['public'] ) {
				$services[] = $rule['public'];
			}
		}
		$locked = in_array( $job->post_status, array( 'zjm_rejected', 'zjm_takendown' ), true );

		echo '<div class="wrap"><h1>' . esc_html( get_the_title( $job ) ) . '</h1>';
		self::notice();
		echo '<p><a href="' . esc_url( admin_url( 'admin.php?page=' . self::SLUG ) ) . '">&larr; ' . esc_html__( 'Back to the queue', 'zest-job-map' ) . '</a> &nbsp; ' . self::flags_html( $m['_zjm_flags'] ) . '</p>'; // phpcs:ignore WordPress.Security.EscapeOutput
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		wp_nonce_field( 'zjm_save_' . $job->ID );
		echo '<input type="hidden" name="action" value="zjm_save"><input type="hidden" name="job" value="' . (int) $job->ID . '">';
		echo '<div class="zjm-grid"><div>';

		// Photos.
		echo '<div class="zjm-box"><h2>' . esc_html( sprintf( __( 'Photos — pick 1 to %d, choose a cover', 'zest-job-map' ), (int) ZJM_Settings::get( 'max_photos' ) ) ) . '</h2><div class="zjm-photos">';
		foreach ( $all as $pid ) {
			$pid = (int) $pid;
			if ( ! $pid || ! get_post( $pid ) ) {
				continue;
			}
			echo '<div class="zjm-photo">' . wp_get_attachment_image( $pid, 'medium' ); // phpcs:ignore WordPress.Security.EscapeOutput
			echo '<label><input type="checkbox" name="photos[]" value="' . $pid . '"' . checked( in_array( $pid, $chosen, true ), true, false ) . '> ' . esc_html__( 'Use', 'zest-job-map' ) . '</label> &nbsp; ';
			echo '<label><input type="radio" name="cover" value="' . $pid . '"' . checked( $pid, $cover, false ) . '> ' . esc_html__( 'Cover', 'zest-job-map' ) . '</label>';
			echo '<input type="text" name="alt[' . $pid . ']" placeholder="' . esc_attr__( 'Alt text: what the photo shows', 'zest-job-map' ) . '" value="' . esc_attr( get_post_meta( $pid, '_wp_attachment_image_alt', true ) ) . '"></div>';
		}
		echo '</div><p class="description">' . esc_html__( 'Check each photo for faces, house numbers, plates and street signs. Crop or blur those in Media before you approve.', 'zest-job-map' ) . '</p></div>';

		// Notes and write-up.
		echo '<div class="zjm-box"><h2>' . esc_html__( 'Step 1 — quick notes', 'zest-job-map' ) . '</h2>';
		echo '<p class="description">' . esc_html__( 'Tech notes from FieldRoutes are filled in. Office only: never shown on the site.', 'zest-job-map' ) . '</p>';
		self::textarea( '_zjm_tech_notes', $m['_zjm_tech_notes'], 4 );
		if ( ZJM_AI::configured() && ! $locked ) {
			echo '<p><button type="button" class="button button-secondary" id="zjm-ai" data-job="' . (int) $job->ID . '" data-nonce="' . esc_attr( wp_create_nonce( 'zjm_ai_' . $job->ID ) ) . '">' . esc_html__( 'Write with AI', 'zest-job-map' ) . '</button> <span id="zjm-ai-status" class="description"></span></p>';
			echo '<p class="description">' . esc_html__( 'Claude reads these notes, the job facts and up to 4 chosen photos, then fills in the title, write-up, alt text and Google post. Check and edit before you approve.', 'zest-job-map' ) . '</p>';
			echo '<div id="zjm-ai-warn" class="notice notice-warning inline" style="display:none"></div>';
		} elseif ( ! ZJM_AI::configured() ) {
			echo '<p class="description">' . esc_html__( 'Add ZJM_ANTHROPIC_API_KEY to wp-config.php to turn on "Write with AI".', 'zest-job-map' ) . '</p>';
		}
		echo '</div>';

		echo '<div class="zjm-box"><h2>' . esc_html__( 'Step 2 — title and write-up', 'zest-job-map' ) . '</h2>';
		self::text( 'post_title', __( 'Title', 'zest-job-map' ), $job->post_title );
		echo '<div class="zjm-field"><label class="t">' . esc_html__( 'Write-up (2 to 4 sentences, no names or streets)', 'zest-job-map' ) . '</label>';
		self::textarea( 'zjm_writeup', $m['zjm_writeup'], 5 );
		echo '</div></div>';

		// Preview of the card as visitors will see it, from what is saved.
		echo '<div class="zjm-box"><h2>' . esc_html__( 'Preview', 'zest-job-map' ) . '</h2><p class="description">' . esc_html__( 'As it shows on the site, from the last save. Save draft to refresh it.', 'zest-job-map' ) . '</p>';
		echo '<div style="max-width:380px">' . ZJM_Display::preview( $job->ID ) . '</div></div>'; // phpcs:ignore WordPress.Security.EscapeOutput

		echo '</div><div>';

		// Place.
		echo '<div class="zjm-box"><h2>' . esc_html__( 'Place', 'zest-job-map' ) . '</h2>';
		self::text( 'zjm_neighborhood', __( 'Neighborhood (or the city)', 'zest-job-map' ), $m['zjm_neighborhood'] );
		self::text( 'zjm_city_name', __( 'City', 'zest-job-map' ), $m['zjm_city_name'] );
		echo '<p>' . esc_html( sprintf( __( 'Pin (already blurred): %1$s, %2$s', 'zest-job-map' ), $m['zjm_lat'], $m['zjm_lng'] ) ) . '</p>';
		self::check( 'zjm_city_only', __( 'Show at city level only (bigger blur)', 'zest-job-map' ), $m['zjm_city_only'] );
		echo '</div>';

		// Facts.
		echo '<div class="zjm-box"><h2>' . esc_html__( 'Job facts', 'zest-job-map' ) . '</h2>';
		echo '<div class="zjm-field"><label class="t">' . esc_html__( 'Service', 'zest-job-map' ) . '</label><select name="service">';
		foreach ( $services as $s ) {
			echo '<option' . selected( $s, $service, false ) . '>' . esc_html( $s ) . '</option>';
		}
		echo '</select><p class="description">' . esc_html( sprintf( __( 'FieldRoutes: %s', 'zest-job-map' ), $m['_zjm_fr_service_desc'] ) ) . '</p></div>';
		self::text( 'pests', __( 'Pests or problem (comma list)', 'zest-job-map' ), implode( ', ', is_array( $pests ) ? $pests : array() ) );
		self::select( 'zjm_home_type', __( 'Home type', 'zest-job-map' ), $m['zjm_home_type'], array( '', 'Single-family home', 'Townhome', 'Duplex', 'Business' ) );
		self::select( 'zjm_where', __( 'Where', 'zest-job-map' ), $m['zjm_where'], array( 'Outside', 'Inside and outside', 'Inside', 'Yard', 'Attic', 'Crawl space', 'Garage' ) );
		self::check( 'zjm_show_tech', sprintf( __( 'Show tech first name (%s)', 'zest-job-map' ), $m['zjm_tech_first'] ? $m['zjm_tech_first'] : '—' ), $m['zjm_show_tech'] );
		echo '</div>';

		// Review.
		if ( $m['zjm_review_stars'] ) {
			echo '<div class="zjm-box"><h2>' . esc_html__( 'Review from this visit', 'zest-job-map' ) . '</h2>';
			echo '<p>' . esc_html( str_repeat( '★', (int) $m['zjm_review_stars'] ) . ' — ' . $m['zjm_review_name'] ) . '</p>';
			echo '<div class="zjm-notes">' . esc_html( $m['zjm_review_text'] ) . '</div>';
			self::check( 'zjm_show_review', __( 'Show this review on the card', 'zest-job-map' ), $m['zjm_show_review'] );
			echo '</div>';
		}

		// Google post.
		echo '<div class="zjm-box"><h2>' . esc_html__( 'Google Business post', 'zest-job-map' ) . '</h2>';
		$gbp_line = ZJM_GBP::job_line( $job->ID );
		if ( $gbp_line ) {
			echo '<p><strong>' . esc_html( $gbp_line ) . '</strong></p>';
		} else {
			self::check( '_zjm_gbp_wanted', __( 'Post this job to Google', 'zest-job-map' ), $m['_zjm_gbp_wanted'] );
			echo '<p class="description">' . esc_html( ZJM_GBP::blocked() ? ZJM_GBP::blocked() . ' It will be posted once that is fixed.' : 'It goes out in office hours, oldest approved first, to your closest Google profile.' ) . '</p>';
		}
		echo '<div class="zjm-field"><label class="t">' . esc_html__( 'Google post text (up to 300 characters)', 'zest-job-map' ) . '</label>';
		echo '<textarea name="_zjm_gbp_text" rows="3" maxlength="300">' . esc_textarea( $m['_zjm_gbp_text'] ) . '</textarea></div></div>';

		// Privacy checks and buttons.
		if ( ! $locked ) {
			echo '<div class="zjm-box"><h2>' . esc_html__( 'Before you publish', 'zest-job-map' ) . '</h2>';
			self::check( 'chk_photos', __( 'No faces, house numbers, plates or street signs in the photos', 'zest-job-map' ), 0 );
			self::check( 'chk_text', __( 'No customer name, street or house number in the text', 'zest-job-map' ), 0 );
			self::check( 'chk_ok', __( 'Nothing that would upset this customer to see online', 'zest-job-map' ), 0 );
			echo '<div class="zjm-field"><label class="t">' . esc_html__( 'Reason (for Reject)', 'zest-job-map' ) . '</label>';
			echo '<input type="text" name="reason" value=""></div>';
			echo '<p class="zjm-buttons">';
			echo '<button class="button button-primary" name="do" value="approve">' . esc_html( 'publish' === $job->post_status ? __( 'Save live job', 'zest-job-map' ) : __( 'Approve and publish', 'zest-job-map' ) ) . '</button>';
			echo '<button class="button" name="do" value="draft">' . esc_html__( 'Save draft', 'zest-job-map' ) . '</button>';
			echo '<button class="button" name="do" value="reject">' . esc_html__( 'Reject', 'zest-job-map' ) . '</button>';
			echo '<button class="button" name="do" value="skip" onclick="return confirm(\'' . esc_js( __( 'Reject this job and never pull this property again?', 'zest-job-map' ) ) . '\')">' . esc_html__( 'Skip this property', 'zest-job-map' ) . '</button>';
			if ( 'publish' === $job->post_status ) {
				echo '<button class="button" name="do" value="takedown">' . esc_html__( 'Take down', 'zest-job-map' ) . '</button>';
			}
			echo '</p></div>';
		} else {
			$reason = get_post_meta( $job->ID, '_zjm_reject_reason', true );
			echo '<div class="zjm-box"><p>' . esc_html( ZJM_Post_Types::tabs()[ $job->post_status ] . ( $reason ? ': ' . $reason : '' ) ) . '</p>';
			if ( 'zjm_takendown' === $job->post_status ) {
				echo '<button class="button" name="do" value="restore">' . esc_html__( 'Back to pending', 'zest-job-map' ) . '</button>';
			}
			echo '</div>';
		}
		echo '</div></div></form></div>';
		self::ai_script();
	}

	/** Fills the form from a Claude draft. Nothing is saved until the office presses a button. */
	private static function ai_script() {
		?>
		<script>
		(function () {
			var btn = document.getElementById('zjm-ai');
			if (!btn) { return; }
			var form = btn.closest('form');
			var status = document.getElementById('zjm-ai-status');
			var warn = document.getElementById('zjm-ai-warn');
			function f(name) { return form.querySelector('[name="' + name + '"]'); }
			btn.addEventListener('click', function () {
				var typed = (f('post_title').value + f('zjm_writeup').value + f('_zjm_gbp_text').value).trim();
				var auto = /^.+ in [^,]+$/.test(f('post_title').value) && !f('zjm_writeup').value.trim();
				if (typed && !auto && !window.confirm('Replace the title, write-up and Google post you have typed?')) { return; }
				var data = new FormData();
				data.append('action', 'zjm_ai_write');
				data.append('job', btn.dataset.job);
				data.append('nonce', btn.dataset.nonce);
				data.append('notes', f('_zjm_tech_notes').value);
				data.append('service', f('service').value);
				data.append('neighborhood', f('zjm_neighborhood').value);
				data.append('city', f('zjm_city_name').value);
				data.append('home_type', f('zjm_home_type').value);
				data.append('where', f('zjm_where').value);
				data.append('pests', f('pests').value);
				var cover = form.querySelector('input[name="cover"]:checked');
				var ids = [];
				if (cover) { ids.push(cover.value); }
				form.querySelectorAll('input[name="photos[]"]:checked').forEach(function (c) { if (ids.indexOf(c.value) < 0) { ids.push(c.value); } });
				ids.forEach(function (id) { data.append('photos[]', id); });
				btn.disabled = true;
				status.textContent = 'Writing… this takes 10 to 30 seconds.';
				warn.style.display = 'none';
				fetch(window.ajaxurl, { method: 'POST', body: data, credentials: 'same-origin' })
					.then(function (r) { return r.json(); })
					.then(function (r) {
						if (!r.success) { throw new Error(r.data && r.data.message ? r.data.message : 'Something went wrong.'); }
						var d = r.data;
						f('post_title').value = d.title;
						f('zjm_writeup').value = d.writeup;
						f('_zjm_gbp_text').value = d.gbp_text;
						if (d.pests && !f('pests').value.trim()) { f('pests').value = d.pests; }
						if (d.where && !f('zjm_where').value) { f('zjm_where').value = d.where; }
						if (d.home_type && !f('zjm_home_type').value) { f('zjm_home_type').value = d.home_type; }
						Object.keys(d.alt || {}).forEach(function (id) {
							var box = f('alt[' + id + ']');
							if (box && !box.value.trim()) { box.value = d.alt[id]; }
						});
						if (d.warnings && d.warnings.length) {
							warn.innerHTML = '';
							var p = document.createElement('p');
							p.textContent = 'Claude noticed: ' + d.warnings.join(' · ');
							warn.appendChild(p);
							warn.style.display = '';
						}
						status.textContent = 'Done. Read it over and edit before you approve.';
					})
					.catch(function (e) { status.textContent = e.message; })
					.then(function () { btn.disabled = false; });
			});
		})();
		</script>
		<?php
	}

	public static function handle_save() {
		self::need_cap();
		$id  = isset( $_POST['job'] ) ? (int) $_POST['job'] : 0;
		check_admin_referer( 'zjm_save_' . $id );
		$job = get_post( $id );
		if ( ! $job || ZJM_Post_Types::TYPE !== $job->post_type ) {
			wp_die( esc_html__( 'Job not found.', 'zest-job-map' ) );
		}
		$do   = isset( $_POST['do'] ) ? sanitize_key( $_POST['do'] ) : 'draft';
		$back = admin_url( 'admin.php?page=zjm-review&job=' . $id );
		$p    = wp_unslash( $_POST );

		if ( 'reject' === $do || 'skip' === $do ) {
			update_post_meta( $id, '_zjm_reject_reason', sanitize_text_field( isset( $p['reason'] ) ? $p['reason'] : '' ) );
			if ( 'skip' === $do ) {
				ZJM_Pull::skip_property( get_post_meta( $id, '_zjm_property_tag', true ) );
			}
			ZJM_Photos::delete_for_job( $id );
			wp_update_post( array( 'ID' => $id, 'post_status' => 'zjm_rejected' ) );
			self::back( admin_url( 'admin.php?page=' . self::SLUG ), 'skip' === $do ? 'Rejected. This property will not be pulled again.' : 'Rejected. Its photos were deleted.' );
		}
		if ( 'takedown' === $do ) {
			wp_update_post( array( 'ID' => $id, 'post_status' => 'zjm_takendown' ) );
			self::back( $back, 'Taken down.' );
		}
		if ( 'restore' === $do ) {
			wp_update_post( array( 'ID' => $id, 'post_status' => 'pending' ) );
			self::back( $back, 'Back in the queue.' );
		}

		// Save every field first, so nothing typed is lost even when approval is refused.
		$all     = array_map( 'intval', (array) get_post_meta( $id, '_zjm_all_photo_ids', true ) );
		$picked  = array_values( array_intersect( array_map( 'intval', isset( $p['photos'] ) ? (array) $p['photos'] : array() ), $all ) );
		$cover   = isset( $p['cover'] ) ? (int) $p['cover'] : 0;
		if ( $cover && in_array( $cover, $picked, true ) ) {
			$picked = array_values( array_unique( array_merge( array( $cover ), $picked ) ) );
		}
		$picked = array_slice( $picked, 0, (int) ZJM_Settings::get( 'max_photos' ) );
		foreach ( isset( $p['alt'] ) ? (array) $p['alt'] : array() as $pid => $alt ) {
			if ( in_array( (int) $pid, $all, true ) ) {
				update_post_meta( (int) $pid, '_wp_attachment_image_alt', sanitize_text_field( $alt ) );
			}
		}
		update_post_meta( $id, 'zjm_photo_ids', $picked );

		foreach ( array( 'zjm_neighborhood', 'zjm_city_name', 'zjm_home_type', 'zjm_where' ) as $k ) {
			update_post_meta( $id, $k, sanitize_text_field( isset( $p[ $k ] ) ? $p[ $k ] : '' ) );
		}
		foreach ( array( 'zjm_writeup', '_zjm_tech_notes', '_zjm_gbp_text' ) as $k ) {
			update_post_meta( $id, $k, sanitize_textarea_field( isset( $p[ $k ] ) ? $p[ $k ] : '' ) );
		}
		foreach ( array( 'zjm_show_tech', 'zjm_show_review', '_zjm_gbp_wanted' ) as $k ) {
			update_post_meta( $id, $k, empty( $p[ $k ] ) ? 0 : 1 );
		}

		// City level: re-blur from the saved point with the bigger grid. The true point is not kept, so this widens, never narrows.
		$city_only = empty( $p['zjm_city_only'] ) ? 0 : 1;
		if ( $city_only && ! get_post_meta( $id, 'zjm_city_only', true ) ) {
			$cell = (float) ZJM_Settings::get( 'city_blur_miles' );
			list( $lat, $lng ) = ZJM_Privacy::blur( get_post_meta( $id, 'zjm_lat', true ), get_post_meta( $id, 'zjm_lng', true ), 'city-' . $id, $cell, $cell / 2 );
			update_post_meta( $id, 'zjm_lat', $lat );
			update_post_meta( $id, 'zjm_lng', $lng );
			ZJM_Photos::retag_job( $id ); // photos carry the new, wider point
		}
		update_post_meta( $id, 'zjm_city_only', $city_only || get_post_meta( $id, '_zjm_sensitive', true ) ? 1 : 0 );

		$services = wp_list_pluck( ZJM_Settings::get( 'service_map' ), 'public' );
		if ( isset( $p['service'] ) && in_array( $p['service'], $services, true ) && 'skip' !== $p['service'] ) {
			wp_set_object_terms( $id, $p['service'], 'zjm_service' );
		}
		$pests = array_filter( array_map( 'trim', explode( ',', sanitize_text_field( isset( $p['pests'] ) ? $p['pests'] : '' ) ) ) );
		wp_set_object_terms( $id, $pests, 'zjm_pest' );
		$city = sanitize_text_field( isset( $p['zjm_city_name'] ) ? $p['zjm_city_name'] : '' );
		if ( $city ) {
			wp_set_object_terms( $id, $city, 'zjm_city' );
		}
		$title = sanitize_text_field( isset( $p['post_title'] ) ? $p['post_title'] : '' );

		if ( 'approve' !== $do ) {
			wp_update_post( array( 'ID' => $id, 'post_title' => $title, 'post_status' => 'publish' === $job->post_status ? 'publish' : 'draft' ) );
			self::back( $back, 'Saved.' );
		}

		$problems = self::approve_problems( $id, $title, $p, $picked );
		if ( $problems ) {
			wp_update_post( array( 'ID' => $id, 'post_title' => $title, 'post_status' => 'publish' === $job->post_status ? 'publish' : 'draft' ) );
			self::back( $back, 'Saved, not published: ' . implode( ' ', $problems ), true );
		}
		wp_update_post( array( 'ID' => $id, 'post_title' => $title, 'post_status' => 'publish' ) );
		if ( ! get_post_meta( $id, '_zjm_approved_at', true ) ) {
			update_post_meta( $id, '_zjm_approved_by', get_current_user_id() );
			update_post_meta( $id, '_zjm_approved_at', current_time( 'mysql' ) );
		}
		self::back( admin_url( 'admin.php?page=' . self::SLUG ), 'Approved. It is live on every page with a matching job block.' );
	}

	/** Every reason a job cannot go live yet. Empty means it can. */
	public static function approve_problems( $id, $title, array $p, array $picked ) {
		$out = array();
		if ( empty( $p['chk_photos'] ) || empty( $p['chk_text'] ) || empty( $p['chk_ok'] ) ) {
			$out[] = 'Tick all three checks.';
		}
		if ( ! $picked ) {
			$out[] = 'Pick at least one photo.';
		}
		if ( '' === $title ) {
			$out[] = 'Add a title.';
		}
		$writeup = (string) get_post_meta( $id, 'zjm_writeup', true );
		if ( '' === trim( $writeup ) ) {
			$out[] = 'Add a write-up.';
		}
		foreach ( array( $title, $writeup, get_post_meta( $id, 'zjm_neighborhood', true ), get_post_meta( $id, '_zjm_gbp_text', true ) ) as $text ) {
			if ( ZJM_Privacy::looks_like_address( $text ) ) {
				$out[] = 'A street address shows in the text.';
				break;
			}
		}
		$cust = (int) get_post_meta( $id, '_zjm_fr_customer_id', true );
		if ( $cust && false !== strpos( $title . ' ' . $writeup, (string) $cust ) ) {
			$out[] = 'The customer number shows in the text.';
		}
		$twin = self::copycat( $id, $writeup );
		if ( $twin ) {
			$out[] = 'The write-up reads almost the same as "' . $twin . '". Change it so each card says something of its own.';
		}
		return $out;
	}

	/** Title of a recent live job whose write-up matches this one by more than 80%, or ''. */
	public static function copycat( $id, $writeup ) {
		$writeup = strtolower( trim( (string) $writeup ) );
		if ( strlen( $writeup ) < 40 ) {
			return '';
		}
		$recent = get_posts( array( 'post_type' => ZJM_Post_Types::TYPE, 'post_status' => 'publish', 'posts_per_page' => 50, 'exclude' => array( (int) $id ), 'orderby' => 'date', 'order' => 'DESC' ) );
		foreach ( $recent as $other ) {
			$text = strtolower( trim( (string) get_post_meta( $other->ID, 'zjm_writeup', true ) ) );
			if ( '' === $text ) {
				continue;
			}
			similar_text( $writeup, $text, $pct );
			if ( $pct > 80 ) {
				return get_the_title( $other );
			}
		}
		return '';
	}

	/* ---------- Log and settings ---------- */

	public static function page_log() {
		self::need_cap();
		echo '<div class="wrap"><h1>' . esc_html__( 'Pull log', 'zest-job-map' ) . '</h1>';
		self::pull_line();
		$daily = get_option( 'zjm_daily_last' );
		if ( $daily ) {
			echo '<p>' . esc_html( 'Daily run ' . $daily['at'] . ': ' . ( $daily['notes'] ? implode( ' ', $daily['notes'] ) : 'nothing to do.' ) ) . '</p>';
		}
		echo '<table class="widefat striped"><thead><tr>';
		foreach ( array( 'Started', 'By', 'Result', 'FieldRoutes calls', 'Visits found', 'New jobs', 'Skipped', 'Notes' ) as $h ) {
			echo '<th>' . esc_html( $h ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		foreach ( ZJM_Pull::recent_log( 30 ) as $r ) {
			echo '<tr><td>' . esc_html( $r['started_at'] ) . '</td><td>' . esc_html( $r['trigger_by'] ) . '</td><td>' . esc_html( $r['result'] ) . '</td><td>' . (int) $r['calls'] . '</td><td>' . (int) $r['found'] . '</td><td>' . (int) $r['created'] . '</td><td>' . (int) $r['skipped'] . '</td>';
			echo '<td><details><summary>' . esc_html__( 'show', 'zest-job-map' ) . '</summary><div class="zjm-notes">' . esc_html( $r['notes'] ) . '</div></details></td></tr>';
		}
		echo '</tbody></table></div>';
	}

	public static function page_settings() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Not allowed.', 'zest-job-map' ) );
		}
		$s = ZJM_Settings::all();
		echo '<div class="wrap"><h1>' . esc_html__( 'Job map settings', 'zest-job-map' ) . '</h1>';
		self::notice();
		echo '<p>' . esc_html( ZJM_Settings::fr_configured() ? __( 'FieldRoutes keys: set in wp-config.php.', 'zest-job-map' ) : __( 'FieldRoutes keys: missing from wp-config.php.', 'zest-job-map' ) ) . '</p>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="max-width:700px">';
		wp_nonce_field( 'zjm_settings' );
		echo '<input type="hidden" name="action" value="zjm_settings">';
		self::text( 'blur_miles', __( 'Map blur grid, miles', 'zest-job-map' ), $s['blur_miles'] );
		self::text( 'min_offset_miles', __( 'Least distance from the real house, miles', 'zest-job-map' ), $s['min_offset_miles'] );
		self::text( 'city_blur_miles', __( 'City-level blur grid, miles', 'zest-job-map' ), $s['city_blur_miles'] );
		self::text( 'sensitive_words', __( 'Sensitive service words (comma list)', 'zest-job-map' ), implode( ', ', (array) $s['sensitive_words'] ) );
		self::text( 'optout_flag', __( 'FieldRoutes flag that means "no website photos"', 'zest-job-map' ), $s['optout_flag'] );
		self::text( 'repeat_days', __( 'One job per property and service every this many days', 'zest-job-map' ), $s['repeat_days'] );
		self::text( 'max_photos', __( 'Most photos per job', 'zest-job-map' ), $s['max_photos'] );
		self::text( 'last_pull', __( 'Pull photos added after (FieldRoutes time)', 'zest-job-map' ), $s['last_pull'] ? $s['last_pull'] : $s['pull_start'] . ' 00:00:00' );
		echo '<h2>' . esc_html__( 'Website', 'zest-job-map' ) . '</h2>';
		echo '<div class="zjm-field"><label class="t" for="hubs">' . esc_html__( 'City hub pages, one per line: Rocklin = /recent-work/rocklin/', 'zest-job-map' ) . '</label><textarea id="hubs" name="hubs" rows="6" style="width:100%">' . esc_textarea( ZJM_Settings::pairs_text( (array) $s['hubs'] ) ) . '</textarea></div>';
		echo '<div class="zjm-field"><label class="t" for="service_pages">' . esc_html__( 'Service pages, one per line: Rodent Exclusion = /rodent-control/', 'zest-job-map' ) . '</label><textarea id="service_pages" name="service_pages" rows="6" style="width:100%">' . esc_textarea( ZJM_Settings::pairs_text( (array) $s['service_pages'] ) ) . '</textarea></div>';
		self::text( 'recent_work_url', __( 'Recent Work page (cities with no hub link here)', 'zest-job-map' ), $s['recent_work_url'] );
		self::text( 'quote_url', __( 'Get a quote link', 'zest-job-map' ), $s['quote_url'] );
		self::text( 'accent', __( 'Brand color for tags and buttons (#hex)', 'zest-job-map' ), $s['accent'] );
		self::text( 'min_jobs', __( 'Hide a block with fewer jobs than', 'zest-job-map' ), $s['min_jobs'] );
		self::text( 'business_id', __( 'Business record @id in schema (blank = your-site/#organization)', 'zest-job-map' ), $s['business_id'] );
		self::check( 'indexnow', __( 'Tell Bing (IndexNow) when a page gets a new job', 'zest-job-map' ), $s['indexnow'] );
		echo '<p class="description">' . esc_html( 'RSS feed of live jobs: ' . get_feed_link( ZJM_Feeds::FEED ) . ' · JSON feed: ' . rest_url( 'zjm/v1/jobs' ) ) . '</p>';
		echo '<h2>' . esc_html__( 'Write with AI', 'zest-job-map' ) . '</h2>';
		echo '<p>' . esc_html( ZJM_AI::configured() ? 'Claude API key: set in wp-config.php. Model: ' . ZJM_AI::model() . '. ' . ZJM_AI::usage_line() : 'Claude API key: not set. Add ZJM_ANTHROPIC_API_KEY to wp-config.php.' ) . '</p>';
		echo '<div class="zjm-field"><label class="t" for="ai_rules">' . esc_html__( 'House style for drafts (one rule per line)', 'zest-job-map' ) . '</label><textarea id="ai_rules" name="ai_rules" rows="5" style="width:100%">' . esc_textarea( '' !== trim( (string) $s['ai_rules'] ) ? $s['ai_rules'] : ZJM_AI::default_rules() ) . '</textarea></div>';
		self::gbp_settings( $s );
		echo '<h2>' . esc_html__( 'Services', 'zest-job-map' ) . '</h2><p class="description">' . esc_html__( 'A FieldRoutes service type goes to the first row whose words it contains. Unticked rows are never pulled.', 'zest-job-map' ) . '</p>';
		echo '<table class="widefat"><thead><tr><th>' . esc_html__( 'On', 'zest-job-map' ) . '</th><th>' . esc_html__( 'Name on the site', 'zest-job-map' ) . '</th><th>' . esc_html__( 'FieldRoutes words', 'zest-job-map' ) . '</th></tr></thead><tbody>';
		foreach ( $s['service_map'] as $i => $rule ) {
			echo '<tr><td><input type="checkbox" name="map[' . (int) $i . '][on]" value="1"' . checked( $rule['on'], true, false ) . ( 'skip' === $rule['public'] ? ' disabled' : '' ) . '></td>';
			echo '<td>' . esc_html( 'skip' === $rule['public'] ? __( '(never shown)', 'zest-job-map' ) : $rule['public'] ) . '</td>';
			echo '<td><input type="text" style="width:100%" name="map[' . (int) $i . '][match]" value="' . esc_attr( implode( ', ', $rule['match'] ) ) . '"></td></tr>';
		}
		echo '</tbody></table><p><button class="button button-primary">' . esc_html__( 'Save', 'zest-job-map' ) . '</button></p></form>';
		// Google buttons are their own small forms, outside the settings form.
		if ( ZJM_GBP::has_client() ) {
			echo '<h2>' . esc_html__( 'Google buttons', 'zest-job-map' ) . '</h2><p>';
			echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline">';
			wp_nonce_field( 'zjm_gbp_connect' );
			echo '<input type="hidden" name="action" value="zjm_gbp_connect"><button class="button">' . esc_html( ZJM_GBP::connected() ? __( 'Connect Google again', 'zest-job-map' ) : __( 'Connect Google', 'zest-job-map' ) ) . '</button></form> ';
			if ( ZJM_GBP::connected() ) {
				echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline">';
				wp_nonce_field( 'zjm_gbp_load' );
				echo '<input type="hidden" name="action" value="zjm_gbp_load"><button class="button">' . esc_html__( 'Load my Google profiles', 'zest-job-map' ) . '</button></form>';
			}
			echo '</p>';
		}
		echo '</div>';
	}

	private static function gbp_settings( array $s ) {
		echo '<h2>' . esc_html__( 'Google Business posts', 'zest-job-map' ) . '</h2>';
		if ( ! ZJM_GBP::has_client() ) {
			echo '<p>' . esc_html__( 'Not set up. Add ZJM_GOOGLE_CLIENT_ID and ZJM_GOOGLE_CLIENT_SECRET to wp-config.php (steps in the README).', 'zest-job-map' ) . '</p>';
			echo '<p class="description">' . esc_html( 'Redirect URI to give Google: ' . ZJM_GBP::redirect_uri() ) . '</p>';
			return;
		}
		echo '<p>' . esc_html( ZJM_GBP::connected() ? 'Google: connected. ' . ZJM_GBP::status_line() : 'Google: not connected. Press "Connect Google" at the bottom of this page.' ) . '</p>';
		echo '<p class="description">' . esc_html( 'Redirect URI to give Google: ' . ZJM_GBP::redirect_uri() ) . '</p>';
		self::check( 'gbp_on', __( 'Post approved jobs to Google', 'zest-job-map' ), $s['gbp_on'] );
		self::text( 'gbp_per_day', __( 'Most Google posts a day', 'zest-job-map' ), $s['gbp_per_day'] );
		$locs = ZJM_GBP::locations( false );
		if ( $locs ) {
			echo '<p>' . esc_html__( 'Profiles that get posts (each job goes to the closest one):', 'zest-job-map' ) . '</p>';
			foreach ( $locs as $i => $loc ) {
				echo '<label style="display:block"><input type="checkbox" name="gbp_loc[' . (int) $i . ']" value="1"' . checked( ! empty( $loc['on'] ), true, false ) . '> ' . esc_html( $loc['title'] . ( $loc['address'] ? ' — ' . $loc['address'] : '' ) . ( '' === $loc['lat'] ? ' (no map pin on Google)' : '' ) ) . '</label>';
			}
		}
	}

	public static function handle_settings() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Not allowed.', 'zest-job-map' ) );
		}
		check_admin_referer( 'zjm_settings' );
		$p    = wp_unslash( $_POST );
		$list = function ( $v ) {
			return array_values( array_filter( array_map( 'trim', explode( ',', strtolower( sanitize_text_field( $v ) ) ) ) ) );
		};
		ZJM_Settings::set( 'blur_miles', max( 0.25, (float) $p['blur_miles'] ) );
		ZJM_Settings::set( 'min_offset_miles', max( 0.1, (float) $p['min_offset_miles'] ) );
		ZJM_Settings::set( 'city_blur_miles', max( 1.0, (float) $p['city_blur_miles'] ) );
		ZJM_Settings::set( 'sensitive_words', $list( $p['sensitive_words'] ) );
		ZJM_Settings::set( 'optout_flag', sanitize_text_field( $p['optout_flag'] ) );
		ZJM_Settings::set( 'repeat_days', max( 0, (int) $p['repeat_days'] ) );
		ZJM_Settings::set( 'max_photos', min( 12, max( 1, (int) $p['max_photos'] ) ) );
		$last = sanitize_text_field( $p['last_pull'] );
		if ( preg_match( '/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/', $last ) ) {
			ZJM_Settings::set( 'last_pull', strlen( $last ) === 10 ? $last . ' 00:00:00' : $last );
		}
		ZJM_Settings::set( 'hubs', ZJM_Settings::parse_pairs( sanitize_textarea_field( $p['hubs'] ) ) );
		ZJM_Settings::set( 'service_pages', ZJM_Settings::parse_pairs( sanitize_textarea_field( $p['service_pages'] ) ) );
		ZJM_Settings::set( 'recent_work_url', sanitize_text_field( $p['recent_work_url'] ) );
		ZJM_Settings::set( 'quote_url', sanitize_text_field( $p['quote_url'] ) );
		ZJM_Settings::set( 'accent', sanitize_hex_color( $p['accent'] ) ? sanitize_hex_color( $p['accent'] ) : '#412065' );
		ZJM_Settings::set( 'min_jobs', max( 1, (int) $p['min_jobs'] ) );
		ZJM_Settings::set( 'business_id', esc_url_raw( $p['business_id'] ) );
		ZJM_Settings::set( 'indexnow', ! empty( $p['indexnow'] ) );
		ZJM_Settings::set( 'ai_rules', sanitize_textarea_field( isset( $p['ai_rules'] ) ? $p['ai_rules'] : '' ) );
		ZJM_Settings::set( 'gbp_on', ! empty( $p['gbp_on'] ) );
		ZJM_Settings::set( 'gbp_per_day', min( 10, max( 1, isset( $p['gbp_per_day'] ) ? (int) $p['gbp_per_day'] : 1 ) ) );
		$locs = ZJM_GBP::locations( false );
		foreach ( $locs as $i => $loc ) {
			$locs[ $i ]['on'] = ! empty( $p['gbp_loc'][ $i ] );
		}
		ZJM_Settings::set( 'gbp_locations', $locs );
		ZJM_Display::changed(); // links and colors are in cached pages
		$map = ZJM_Settings::get( 'service_map' );
		foreach ( $map as $i => $rule ) {
			if ( isset( $p['map'][ $i ]['match'] ) ) {
				$map[ $i ]['match'] = $list( $p['map'][ $i ]['match'] );
			}
			if ( 'skip' !== $rule['public'] ) {
				$map[ $i ]['on'] = ! empty( $p['map'][ $i ]['on'] );
			}
		}
		ZJM_Settings::set( 'service_map', $map );
		self::back( admin_url( 'admin.php?page=zjm-settings' ), 'Saved.' );
	}

	/* ---------- Helpers ---------- */

	private static function need_cap() {
		if ( ! current_user_can( ZJM_CAP ) ) {
			wp_die( esc_html__( 'Not allowed.', 'zest-job-map' ) );
		}
	}

	private static function meta( $id ) {
		$keys = array_merge( ZJM_Post_Types::PUBLIC_META, array( '_zjm_flags', '_zjm_tech_notes', '_zjm_fr_service_desc', '_zjm_gbp_wanted', '_zjm_gbp_text', '_zjm_sensitive' ) );
		$out  = array();
		foreach ( $keys as $k ) {
			$out[ $k ] = get_post_meta( $id, $k, true );
		}
		return $out;
	}

	private static function flags_html( $flags ) {
		$words = array(
			'sensitive'           => array( 'Sensitive: city-level pin', true ),
			'no_tech_notes'       => array( 'No tech notes', true ),
			'notes_name_a_street' => array( 'Notes name a street', true ),
			'review'              => array( 'Has a review', false ),
		);
		$out = '';
		foreach ( (array) $flags as $f ) {
			if ( isset( $words[ $f ] ) ) {
				$out .= '<span class="zjm-flag' . ( $words[ $f ][1] ? ' warn' : '' ) . '">' . esc_html( $words[ $f ][0] ) . '</span>';
			}
		}
		return $out;
	}

	private static function back( $url, $msg, $error = false ) {
		set_transient( 'zjm_notice_' . get_current_user_id(), array( $msg, $error ), 60 );
		wp_safe_redirect( $url );
		exit;
	}

	private static function notice() {
		$key = 'zjm_notice_' . get_current_user_id();
		$n   = get_transient( $key );
		if ( $n ) {
			delete_transient( $key );
			echo '<div class="notice notice-' . ( $n[1] ? 'error' : 'success' ) . ' is-dismissible"><p>' . esc_html( $n[0] ) . '</p></div>';
		}
	}

	private static function text( $name, $label, $value ) {
		echo '<div class="zjm-field"><label class="t" for="' . esc_attr( $name ) . '">' . esc_html( $label ) . '</label><input type="text" id="' . esc_attr( $name ) . '" name="' . esc_attr( $name ) . '" value="' . esc_attr( $value ) . '"></div>';
	}

	private static function textarea( $name, $value, $rows ) {
		echo '<textarea name="' . esc_attr( $name ) . '" rows="' . (int) $rows . '" style="width:100%">' . esc_textarea( $value ) . '</textarea>';
	}

	private static function check( $name, $label, $on ) {
		echo '<div class="zjm-field"><label><input type="checkbox" name="' . esc_attr( $name ) . '" value="1"' . checked( (bool) $on, true, false ) . '> ' . esc_html( $label ) . '</label></div>';
	}

	private static function select( $name, $label, $value, array $choices ) {
		echo '<div class="zjm-field"><label class="t">' . esc_html( $label ) . '</label><select name="' . esc_attr( $name ) . '">';
		foreach ( $choices as $c ) {
			echo '<option value="' . esc_attr( $c ) . '"' . selected( $c, $value, false ) . '>' . esc_html( '' === $c ? '—' : $c ) . '</option>';
		}
		echo '</select></div>';
	}
}
