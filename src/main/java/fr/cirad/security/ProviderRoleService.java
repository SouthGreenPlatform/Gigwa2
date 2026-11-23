package fr.cirad.security;

import java.util.List;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.core.user.OAuth2User;

public interface ProviderRoleService {

    String PROFILE_UNAVAILABLE = "provider_profile_unavailable";
    String ROLE_NOT_FOUND = "gigwa_role_not_found";

    /**
     * @return the Gigwa authorities of the user
     * @throws org.springframework.security.access.AccessDeniedException with PROFILE_UNAVAILABLE
     *         if the profile cannot be fetched, or ROLE_NOT_FOUND if the user has no usable role
     */
    List<GrantedAuthority> getAuthorities(OAuth2User user);
}
