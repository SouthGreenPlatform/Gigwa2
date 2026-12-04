package fr.cirad.security.oidc;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonIgnoreProperties(ignoreUnknown = true)
public class OidcProviderRoleServiceResponse {

    @JsonProperty("account")
    private String account;

    @JsonProperty("dbId")
    private Integer dbId;

    @JsonProperty("externalId")
    private String externalId;

    @JsonProperty("admin")
    private Boolean admin;

    @JsonProperty("fullName")
    @JsonAlias("full_name")
    private String fullName;

    @JsonProperty("expiration")
    private String expiration;

    @JsonProperty("expired")
    private Boolean expired;

    @JsonProperty("hasAcceptedTerms")
    private Boolean hasAcceptedTerms;

    @JsonProperty("acceptedTermsTimestamp")
    private String acceptedTermsTimestamp;

    @JsonProperty("roles")
    private List<Role> roles;

    public String getAccount() {
        return account;
    }

    public void setAccount(String account) {
        this.account = account;
    }

    public Integer getDbId() {
        return dbId;
    }

    public void setDbId(Integer dbId) {
        this.dbId = dbId;
    }

    public String getExternalId() {
        return externalId;
    }

    public void setExternalId(String externalId) {
        this.externalId = externalId;
    }

    public Boolean getAdmin() {
        return admin;
    }

    public void setAdmin(Boolean admin) {
        this.admin = admin;
    }

    public String getFullName() {
        return fullName;
    }

    public void setFullName(String fullName) {
        this.fullName = fullName;
    }

    public String getExpiration() {
        return expiration;
    }

    public void setExpiration(String expiration) {
        this.expiration = expiration;
    }

    public Boolean getExpired() {
        return expired;
    }

    public void setExpired(Boolean expired) {
        this.expired = expired;
    }

    public Boolean getHasAcceptedTerms() {
        return hasAcceptedTerms;
    }

    public void setHasAcceptedTerms(Boolean hasAcceptedTerms) {
        this.hasAcceptedTerms = hasAcceptedTerms;
    }

    public String getAcceptedTermsTimestamp() {
        return acceptedTermsTimestamp;
    }

    public void setAcceptedTermsTimestamp(String acceptedTermsTimestamp) {
        this.acceptedTermsTimestamp = acceptedTermsTimestamp;
    }

    public List<Role> getRoles() {
        return roles;
    }

    public void setRoles(List<Role> roles) {
        this.roles = roles;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Role {

        @JsonProperty("name")
        private String name;

        @JsonProperty("database_roles")
        private List<DatabaseRole> dbRoles;

        @JsonProperty("project_roles")
        private List<ProjectRole> projectRoles;

        public String getName() {
            return name;
        }

        public void setName(String name) {
            this.name = name;
        }

        public List<DatabaseRole> getDbRoles() {
            return dbRoles;
        }

        public void setDbRoles(List<DatabaseRole> dbRoles) {
            this.dbRoles = dbRoles;
        }

        public List<ProjectRole> getProjectRoles() {
            return projectRoles;
        }

        public void setProjectRoles(List<ProjectRole> projectRoles) {
            this.projectRoles = projectRoles;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class DatabaseRole {

        @JsonProperty("database")
        private String database;

        @JsonProperty("role")
        private String role;

        public String getRole() {
            return role;
        }

        public void setRole(String role) {
            this.role = role;
        }

        public String getDatabase() {
            return database;
        }

        public void setDatabase(String database) {
            this.database = database;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class ProjectRole {

        @JsonProperty("studyDbId")
        private String studyDbId;

        @JsonProperty("role")
        private String role;

        public String getStudyDbId() {
            return studyDbId;
        }

        public void setStudyDbId(String studyDbId) {
            this.studyDbId = studyDbId;
        }

        public String getRole() {
            return role;
        }

        public void setRole(String role) {
            this.role = role;
        }
    }
}
