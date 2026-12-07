<?php
/**
 * Read-only FieldRoutes client. Same wire format as this repo's Python client (src/fr_mcp/client.py):
 *  - POST {base}/api/{entity}/{action}, body application/x-www-form-urlencoded (not JSON)
 *  - authenticationKey / authenticationToken in the body
 *  - arrays as PHP-style repeated keys: uploadIDs[]=1&uploadIDs[]=2
 *  - search filters as JSON strings: dateAdded={"operator":">","value":"2026-12-05"}
 *  - HTTP 200 even on failure: success:false + errorMessage
 *  - a param FieldRoutes silently ignored shows up in ignoredParams; for a search that means unfiltered rows, so it is an error
 * This plugin never writes to FieldRoutes: only search and get are allowed.
 */

defined( 'ABSPATH' ) || exit;

class ZJM_FR_Error extends Exception {}

class ZJM_FR_Client {

	/** Calls made this request, for the sync log. FieldRoutes allows 60 a minute and 3,000 reads a day, shared with every other tool. */
	public $calls = 0;

	/** Stay well under the 60/min limit. */
	const MAX_CALLS_PER_RUN = 400;

	private $base;
	private $key;
	private $token;

	public function __construct( $base = null, $key = null, $token = null ) {
		$this->base  = rtrim( $base ? $base : ( defined( 'ZJM_FR_BASE_URL' ) ? ZJM_FR_BASE_URL : '' ), '/' );
		$this->key   = $key ? $key : ( defined( 'ZJM_FR_AUTH_KEY' ) ? ZJM_FR_AUTH_KEY : '' );
		$this->token = $token ? $token : ( defined( 'ZJM_FR_AUTH_TOKEN' ) ? ZJM_FR_AUTH_TOKEN : '' );
	}

	/** Encode params the way FieldRoutes reads them. Lists become key[]=v; arrays with string keys (filters) become JSON. */
	public static function encode( array $params ) {
		$pairs = array();
		foreach ( $params as $k => $v ) {
			if ( null === $v ) {
				continue;
			}
			if ( is_array( $v ) && array_values( $v ) === $v ) {
				foreach ( $v as $item ) {
					$pairs[] = rawurlencode( $k . '[]' ) . '=' . rawurlencode( (string) $item );
				}
			} elseif ( is_array( $v ) ) {
				$pairs[] = rawurlencode( $k ) . '=' . rawurlencode( wp_json_encode( $v ) );
			} else {
				$pairs[] = rawurlencode( $k ) . '=' . rawurlencode( (string) $v );
			}
		}
		return implode( '&', $pairs );
	}

	/**
	 * @param string   $entity
	 * @param string   $action   search or get only.
	 * @param array    $params
	 * @param string[] $optional Params FieldRoutes may ignore without it being an error.
	 * @return array Decoded body with the request echo removed.
	 * @throws ZJM_FR_Error
	 */
	public function call( $entity, $action, array $params, array $optional = array() ) {
		if ( ! in_array( $action, array( 'search', 'get' ), true ) ) {
			throw new ZJM_FR_Error( 'This plugin only reads from FieldRoutes.' );
		}
		if ( '' === $this->base || '' === $this->key || '' === $this->token ) {
			throw new ZJM_FR_Error( 'FieldRoutes keys are not set in wp-config.php.' );
		}
		if ( $this->calls >= self::MAX_CALLS_PER_RUN ) {
			throw new ZJM_FR_Error( 'Call cap for one run reached; the rest waits for the next hour.' );
		}
		if ( $this->calls > 0 && 0 === $this->calls % 50 ) {
			sleep( 60 ); // keep under 60 calls a minute
		}
		$this->calls++;

		$body = self::encode(
			array(
				'authenticationKey'   => $this->key,
				'authenticationToken' => $this->token,
			) + $params
		);

		$resp = wp_remote_post(
			$this->base . '/api/' . rawurlencode( $entity ) . '/' . $action,
			array(
				'timeout' => 45,
				'headers' => array( 'Content-Type' => 'application/x-www-form-urlencoded' ),
				'body'    => $body,
			)
		);
		if ( is_wp_error( $resp ) ) {
			throw new ZJM_FR_Error( "$entity/$action: " . $resp->get_error_message() );
		}
		$code = wp_remote_retrieve_response_code( $resp );
		$data = json_decode( wp_remote_retrieve_body( $resp ), true );
		if ( $code >= 400 || ! is_array( $data ) ) {
			throw new ZJM_FR_Error( "$entity/$action: HTTP $code" );
		}
		unset( $data['params'] ); // FieldRoutes echoes the whole request back, keys included: never keep it
		if ( empty( $data['success'] ) ) {
			$msg = isset( $data['errorMessage'] ) ? ( is_array( $data['errorMessage'] ) ? implode( '; ', $data['errorMessage'] ) : $data['errorMessage'] ) : 'failed';
			throw new ZJM_FR_Error( "$entity/$action: $msg" );
		}
		$ignored = isset( $data['ignoredParams'] ) ? array_diff( (array) $data['ignoredParams'], $optional ) : array();
		if ( $ignored ) {
			throw new ZJM_FR_Error( "$entity/$action ignored " . implode( ', ', $ignored ) . ', so the request was not applied as sent' );
		}
		return $data;
	}

	/** Records in a response: FieldRoutes names the key in propertyName / propertyNameData, else the plural entity name. */
	public static function records( array $data, $entity ) {
		foreach ( array( 'propertyNameData', 'propertyName' ) as $hint ) {
			if ( ! empty( $data[ $hint ] ) && isset( $data[ $data[ $hint ] ] ) && is_array( $data[ $data[ $hint ] ] ) ) {
				return array_values( $data[ $data[ $hint ] ] );
			}
		}
		foreach ( array( $entity . 's', $entity ) as $k ) {
			if ( isset( $data[ $k ] ) && is_array( $data[ $k ] ) && ( ! $data[ $k ] || is_array( reset( $data[ $k ] ) ) ) ) {
				return array_values( $data[ $k ] );
			}
		}
		return array();
	}

	/**
	 * Search with includeData; returns records, fetching any beyond the first 1000 with get.
	 */
	public function search_rows( $entity, array $filters, $id_param ) {
		if ( defined( 'ZJM_FR_OFFICE_ID' ) && ! isset( $filters['officeIDs'] ) ) {
			$filters['officeIDs'] = array( (int) ZJM_FR_OFFICE_ID );
		}
		$data = $this->call( $entity, 'search', $filters + array( 'includeData' => 1 ) );
		$rows = self::records( $data, $entity );
		$more = isset( $data[ $entity . 'IDsNoDataExported' ] ) ? (array) $data[ $entity . 'IDsNoDataExported' ] : array();
		if ( $more ) {
			$rows = array_merge( $rows, $this->get_rows( $entity, $more, $id_param ) );
		}
		return $rows;
	}

	/** get by IDs, in chunks of 1000. $id_param differs by entity (document: uploadIDs, serviceType: typeIDs, review: feedbackIDs). */
	public function get_rows( $entity, array $ids, $id_param, array $extra = array(), array $optional = array() ) {
		$ids  = array_values( array_unique( array_filter( array_map( 'intval', $ids ) ) ) );
		$rows = array();
		foreach ( array_chunk( $ids, 1000 ) as $chunk ) {
			$data = $this->call( $entity, 'get', array( $id_param => $chunk ) + $extra, $optional );
			$rows = array_merge( $rows, self::records( $data, $entity ) );
		}
		return $rows;
	}

	/** "12,34" or [12,34] -> [12,34]. FieldRoutes sends several ID lists as comma strings. */
	public static function id_list( $v ) {
		if ( is_array( $v ) ) {
			return array_values( array_filter( array_map( 'intval', $v ) ) );
		}
		return array_values( array_filter( array_map( 'intval', explode( ',', (string) $v ) ) ) );
	}
}
